import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { Check, Copy, Dice, HardDrive, Loader, RefreshCw, TriangleAlert, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Change, DesktopState } from '@/desktop/bridge'
import { tr } from '@/i18n'
import { endSplash } from '@/lib/splash'
import { whatsNew, type Release } from '@/model/changelog'
import { canLeave, desktop, isLocal, isNew, joinHere, randomPassword, signInHere, startAnew, useDesktop } from '@/model/desktop'
import { enter, nowSignedIn } from '@/model/door'
import { HOME, signInTo } from '@/model/servers'
import { SettingRow, SwitchRow } from './calendar/setting-row'
import { ReleaseNotes } from './Changelog'
import { Group } from './Grouped'
import { IconButton } from './IconButton'
import { ListRow, RowText } from './ListRow'
import { ProgressBar } from './LoadingScreen'
import { Notice } from './Notice'
import { ServerList } from './ServerList'
import { ENTER_ERRORS } from './Servers'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/*
 * The app for the computer: where the files are, where the address book is, and the server that runs
 * there. The same page is asked for the first time and later stands in the settings. Only in that app.
 */

const DOWNLOAD = 'https://github.com/thomasrosen/contacts.thomasrosen.me/releases/download/mac-app/Contacts.zip'
const useOpen = create<{ open: boolean }>(() => ({ open: false }))
export const openDesktop = () => useOpen.setState({ open: true })

/** One of several ways: a click takes it. */
const Way = ({ on, title, about, onClick }: { on: boolean; title: string; about: string; onClick: () => void }) => (
  <ListRow role="radio" aria-checked={on} onClick={onClick}>
    <RowText title={title}>
      <span className="block text-xs text-muted-foreground">{about}</span>
    </RowText>
    <Check className={on ? 'size-5 shrink-0 text-blue-600 dark:text-blue-400' : 'invisible size-5 shrink-0'} />
  </ListRow>
)
const About = ({ children }: { children: ReactNode }) => <p className="px-3 py-2.5 text-xs text-muted-foreground">{children}</p>
const field = 'h-9 min-w-0 flex-1 text-base md:text-sm'

type Form = { files: 'here' | 'cloud'; folder: string; database: 'cloud' | 'local'; cloudPassword: string; name: string; password: string; network: boolean }
const formOf = ({ settings, report: r }: DesktopState): Form => ({ files: settings.server ? 'here' : 'cloud', folder: r?.folder ?? '', database: r?.database ?? 'cloud', cloudPassword: '', name: r?.name ?? '', password: '', network: !!r?.network })

/** What is set, with a button to save. `first`: nothing is set yet, and nobody is signed in. */
function DesktopForm({ state, first, onDone }: { state: DesktopState; first?: boolean; onDone: (since?: string) => void }) {
  const [form, setForm] = useState<Form>(() => formOf(state)), [error, setError] = useState(''), [busy, setBusy] = useState(false), [made, setMade] = useState(false), [copied, setCopied] = useState(false), [asking, setAsking] = useState(false)
  const set = (more: Partial<Form>) => (setForm((f) => ({ ...f, ...more })), setError(''))
  const { report: r, settings } = state, here = form.files === 'here', local = here && form.database === 'local', wasLocal = isLocal(state)
  const askCloud = first ? !local : here && !local && !r?.signedIn, moves = !first && local !== wasLocal
  const choose = async () => {
    const folder = await desktop?.chooseFolder(form.folder)
    if (folder) set({ folder, files: 'here' })
  }
  const missing = here && !form.folder ? tr('desktop.folder-missing') : here && form.network && !form.password && !r?.password ? tr('desktop.password-missing') : !here && wasLocal ? tr('desktop.needs-here') : ''

  async function save() {
    let since: string | undefined
    // first the cloud: with a wrong password nothing else is changed
    if (first && !local) {
      const found = await enter('', form.cloudPassword)
      if (typeof found === 'string') return setError(tr(ENTER_ERRORS[found]))
      signInTo(HOME)
      since = nowSignedIn()
    }
    if (moves && !(await canLeave())) return setError(tr('desktop.not-sent'))
    if (moves && local && !r?.whole) return setError(tr('desktop.not-whole'))
    if (here) {
      const change: Change = { folder: form.folder, name: form.name, database: form.database, network: String(form.network), ...(form.password ? { password: form.password } : {}), ...(askCloud && form.cloudPassword ? { 'cloud-password': form.cloudPassword } : {}) }
      const why = await desktop!.setServer(change)
      if (why) return setError(why)
    } else if (settings.server) await desktop!.setApp({ server: false })
    if (moves) return startAnew()
    // with an address book that is only here DesktopStart goes on
    if (!first || since) onDone(since)
  }
  const submit = async () => {
    if (missing) return setError(missing)
    setAsking(false)
    setBusy(true)
    await save().catch((err: Error) => setError(err.message)).finally(() => setBusy(false))
  }
  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault()
        if (moves && !missing) setAsking(true)
        else void submit()
      }}
    >
      <Group title={tr('desktop.files')}>
        <Way on={here} title={tr('desktop.files-here')} about={tr('desktop.files-here-about')} onClick={() => (form.folder ? set({ files: 'here' }) : void choose())} />
        {here && (
          <SettingRow label={tr('archive.folder')}>
            <span className="truncate text-muted-foreground" title={form.folder}>
              {form.folder}
            </span>
            <Button type="button" variant="secondary" size="sm" onClick={() => void choose()}>
              {tr('archive.folder-choose')}
            </Button>
          </SettingRow>
        )}
        <Way on={!here} title={tr('desktop.files-cloud')} about={tr('desktop.files-cloud-about')} onClick={() => set({ files: 'cloud', database: 'cloud' })} />
      </Group>

      <Group title={tr('desktop.database')}>
        <Way on={!local} title={tr('desktop.database-cloud')} about={tr('desktop.database-cloud-about')} onClick={() => set({ database: 'cloud' })} />
        {askCloud && (
          <SettingRow label={tr('archive.cloud-password')}>
            <Input type="password" autoComplete="current-password" aria-label={tr('archive.cloud-password')} className={field} value={form.cloudPassword} onChange={(e) => set({ cloudPassword: e.target.value })} />
          </SettingRow>
        )}
        <Way on={local} title={tr('desktop.database-here')} about={tr('desktop.database-here-about')} onClick={() => set({ database: 'local', files: 'here' })} />
      </Group>

      {here && (
        <Group title={tr('desktop.server')}>
          <SettingRow label={tr('archive.name')}>
            <Input aria-label={tr('archive.name')} className={field} value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </SettingRow>
          <SettingRow label={tr('archive.password')}>
            <Input type={made ? 'text' : 'password'} autoComplete="new-password" aria-label={tr('archive.password')} placeholder={r?.password ? tr('archive.unchanged') : ''} className={field} value={form.password} onChange={(e) => (set({ password: e.target.value }), setMade(false))} />
            <IconButton title={tr('desktop.random')} onClick={() => (set({ password: randomPassword() }), setMade(true), setCopied(false))}>
              <Dice />
            </IconButton>
            {form.password && (
              <IconButton title={copied ? tr('common.copied') : tr('common.copy')} onClick={() => void navigator.clipboard.writeText(form.password).then(() => setCopied(true))}>
                {copied ? <Check /> : <Copy />}
              </IconButton>
            )}
          </SettingRow>
          <SwitchRow label={tr('archive.network')} checked={form.network} onChange={(network) => set({ network })} />
          <About>{made ? tr('desktop.password-copy') : tr('desktop.server-about')}</About>
        </Group>
      )}
      {error && (
        <Notice tone="danger" className="mx-3 mb-4">
          {error}
        </Notice>
      )}
      <div className="mx-3 mb-6">
        <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={busy}>
          {busy && <Loader className="animate-spin" />}
          {tr('common.save')}
        </Button>
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{local ? tr('desktop.switch-here-title') : tr('desktop.switch-cloud-title')}</DialogTitle>
            <DialogDescription>{local ? tr('desktop.switch-here-about') : tr('desktop.switch-cloud-about')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
              {tr('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void submit()}>
              {tr('desktop.switch')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}

/** How the server on this computer stands, and what can be done about it. */
function Standing({ state: { report: r, settings } }: { state: DesktopState }) {
  if (!settings.server || !r) return null
  const act = (label: string, what: Parameters<NonNullable<typeof desktop>['do']>[0]) => (
    <Button key={what} type="button" variant="secondary" size="sm" onClick={() => void desktop!.do(what)}>
      {label}
    </Button>
  )
  const running = r.state === 'running'
  return (
    <Group title={tr('desktop.status')}>
      {r.lines.map((l) => (
        <div key={l.text} className="flex items-center gap-3 px-3 py-2.5 text-sm">
          {l.bad && <TriangleAlert className="size-4.5 shrink-0 text-amber-600" />}
          <span className="min-w-0 flex-1">
            {l.text}
            {l.part !== undefined && (
              <span className="mt-2 block text-blue-600 dark:text-blue-400">
                <ProgressBar wide progress={l.part} label={l.text} />
              </span>
            )}
          </span>
        </div>
      ))}
      {r.why && <About>{r.why}</About>}
      <div className="flex flex-wrap gap-2 px-3 py-2.5">
        {running && act(tr('archive.scan'), 'scan')}
        {running && act(tr('archive.pause'), 'pause')}
        {r.state === 'paused' && act(tr('archive.resume'), 'resume')}
        {r.state === 'no-database' && r.database === 'cloud' && act(tr('archive.new-database'), 'new-database')}
        {r.trusted === false && act(tr('archive.trust'), 'trust')}
        {r.state !== 'no-folder' && act(tr('archive.folder-show'), 'show-folder')}
      </div>
    </Group>
  )
}

/** Opening by itself, and new versions of what runs on this computer. */
function AppGroup({ state: { settings, update, version, commit } }: { state: DesktopState }) {
  const ready = update.phase === 'ready', [news, setNews] = useState<Release[]>([])
  useEffect(() => {
    if (!ready) return
    let on = true
    void whatsNew(version).then((all) => on && setNews(all))
    return () => void (on = false)
  }, [ready, version])
  const note = { none: update.at ? tr('desktop.update-none') : '', loading: tr('desktop.update-loading'), ready: update.version && tr('changelog.version', { version: update.version }), failed: tr('desktop.update-failed'), 'app-too-old': tr('desktop.update-old-about') }[update.phase]
  return (
    <Group title={tr('desktop.app')}>
      <SwitchRow label={tr('archive.login-start')} checked={settings.atLogin} onChange={(atLogin) => void desktop!.setApp({ atLogin })} />
      <SwitchRow
        label={
          <>
            {tr('desktop.auto-update')}
            <span className="block text-xs text-muted-foreground">{tr('desktop.auto-update-about')}</span>
          </>
        }
        checked={settings.autoUpdate}
        onChange={(autoUpdate) => void desktop!.setApp({ autoUpdate })}
      />
      <div className="flex items-center gap-3 px-3 py-2.5">
        <RowText title={tr('desktop.version', { version, commit })} sub={note} wrap />
        {update.phase === 'app-too-old' ? (
          <Button size="sm" nativeButton={false} render={<a href={DOWNLOAD} />}>
            {tr('desktop.update-old')}
          </Button>
        ) : ready ? (
          <Button type="button" size="sm" onClick={() => void desktop!.do('take-update')}>
            {tr('desktop.update-ready')}
          </Button>
        ) : (
          <Button type="button" size="sm" variant="secondary" disabled={update.phase === 'loading'} onClick={() => void desktop!.do('search-update')}>
            <RefreshCw /> {tr('common.search')}
          </Button>
        )}
      </div>
      {update.newApp && update.phase !== 'app-too-old' && (
        <div className="flex items-center gap-3 px-3 py-2.5">
          <RowText title={tr('desktop.new-app')} sub={tr('desktop.new-app-about')} wrap />
          <Button size="sm" nativeButton={false} render={<a href={DOWNLOAD} />}>
            {tr('desktop.update-old')}
          </Button>
        </div>
      )}
      {ready && news.map((r) => <ReleaseNotes key={r.version} release={r} />)}
    </Group>
  )
}

/** Everything about the server on this computer. */
export function DesktopSettings({ state, onClose }: { state: DesktopState; onClose: () => void }) {
  const [saved, setSaved] = useState(0)
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X />
          </RoundButton>
        }
        title={tr('desktop.this-computer')}
        subtitle={saved ? tr('desktop.saved') : undefined}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        <Standing state={state} />
        {/* begins anew with what is set once the server said it */}
        <DesktopForm key={`${saved} ${state.settings.server} ${state.report?.folder} ${state.report?.database} ${state.report?.name} ${state.report?.network}`} state={state} onDone={() => setSaved((n) => n + 1)} />
        <ServerList />
        <AppGroup state={state} />
      </div>
    </div>
  )
}

/** In the settings, and opened by the menu of the app. Lets the window in to the files on this computer, too. */
export function DesktopDialog() {
  const state = useDesktop(), { open } = useOpen(), wanted = state?.open, { state: running, id, database } = state?.report ?? {}
  useEffect(() => {
    if (!wanted) return
    openDesktop()
    void desktop!.do('opened')
  }, [wanted])
  useEffect(() => {
    if (running !== 'running') return
    const join = () => void joinHere().catch(() => {})
    join()
    const timer = setInterval(join, 60_000)
    return () => clearInterval(timer)
  }, [running, id, database])
  return (
    <SheetDialog open={open} onOpenChange={(o) => useOpen.setState({ open: o })} label={tr('desktop.this-computer')}>
      {open && state && <DesktopSettings state={state} onClose={() => useOpen.setState({ open: false })} />}
    </SheetDialog>
  )
}

/** Before anybody is signed in: what is to be set, or, with an address book that is only here, how long it takes to get in. */
export function DesktopStart({ login, onDone }: { login: ReactNode; onDone: (since: string) => void }) {
  const state = useDesktop(), local = !!state && isLocal(state), running = state?.report?.state === 'running'
  const there = !!state && (!state.settings.server || !!state.report)
  useEffect(() => {
    if (there) endSplash()
  }, [there])
  useEffect(() => {
    if (!local || !running) return
    let on = true
    const go = () => void signInHere().then((since) => on && since && onDone(since), () => {})
    go()
    const timer = setInterval(go, 3000)
    return () => {
      on = false
      clearInterval(timer)
    }
  }, [local, running, onDone])
  if (!there) return null
  if (!isNew(state) && !local) return login
  return (
    <div className="h-full overflow-y-auto bg-muted">
      <div className="mx-auto max-w-lg py-8">
        <div className="mb-6 grid justify-items-center gap-3">
          <img src="/icon.svg" alt="" className="size-16 rounded-2xl" />
          <h1 className="text-lg font-semibold">{tr(local ? 'common.contacts' : 'desktop.welcome')}</h1>
        </div>
        {local ? (
          <>
            {!running && (
              <p className="mx-6 mb-4 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <HardDrive className="size-4" /> {tr('desktop.not-running')}
              </p>
            )}
            <Standing state={state} />
          </>
        ) : (
          <DesktopForm state={state} first onDone={(since) => since && onDone(since)} />
        )}
      </div>
    </div>
  )
}
