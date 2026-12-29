import { useEffect, useId, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { Check, ChevronDown, Copy, Database, Dice, HardDrive, Loader, RefreshCw, TriangleAlert, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Change, DesktopState } from '@/desktop/bridge'
import { tr } from '@/i18n'
import { endSplash } from '@/lib/splash'
import { whatsNew, type Release } from '@/model/changelog'
import { canLeave, desktop, isAgain, isLocal, isNew, joinHere, randomPassword, setUpDone, signInHere, startAnew, useDesktop } from '@/model/desktop'
import { leave, nowSignedIn } from '@/model/door'
import { displayName, getThing } from '@/model/ops'
import { addressOf, remember, signInTo, strip, type Known } from '@/model/servers'
import { useApp } from '@/context'
import { ChoiceRow, SettingRow, SwitchRow } from './calendar/setting-row'
import { ReleaseNotes } from './Changelog'
import { AddRow, Group } from './Grouped'
import { IconButton } from './IconButton'
import { ListRow, RowText } from './ListRow'
import { ProgressBar } from './LoadingScreen'
import { Notice } from './Notice'
import { ServerList } from './ServerList'
import { ServerForm, UsedAt } from './Servers'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { SyncRow } from './SyncRow'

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

type R2 = { account: string; bucket: string; key: string; secret: string; endpoint?: string }
type Form = { files: 'here' | 'cloud'; folder: string; database: 'cloud' | 'local'; cloud: string; cloudPassword: string; name: string; password: string; network: boolean; kind: 'archive' | 'relay'; copies: string; r2On: boolean; r2: R2; port: string; ignore: string; apps: string; as: string; cert: string; key: string; deletes: boolean }
const formOf = ({ settings, report: r }: DesktopState): Form => ({
  files: settings.server ? 'here' : 'cloud',
  folder: r?.folder ?? '',
  database: r?.database ?? 'cloud',
  cloud: (r?.cloud ?? location.origin).replace(/^https:\/\//, ''),
  cloudPassword: '',
  name: r?.name ?? '',
  password: '',
  network: !!r?.network,
  kind: r?.config?.kind ?? 'archive',
  copies: String(r?.config?.copies ?? 1),
  r2On: r?.config?.files === 'r2',
  r2: { account: '', bucket: '', key: '', secret: '', ...r?.config?.r2 },
  port: String(r?.port ?? ''),
  ignore: (r?.config?.ignore ?? []).join(', '),
  apps: (r?.config?.apps ?? []).join(', '),
  as: r?.config?.as ?? '',
  cert: r?.config?.https?.cert ?? '',
  key: r?.config?.https?.key ?? '',
  deletes: !!r?.config?.deletes,
})
const listOf = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)
/** With http only where the address says so: a cloud for trying things out on this computer. */
const urlOf = (host: string) => (host === location.host ? location.origin : (addressOf(host) ?? ''))

const TextRow = ({ label, value, onChange, ...more }: { label: string; value: string; onChange: (v: string) => void } & Pick<React.ComponentProps<'input'>, 'type' | 'placeholder' | 'inputMode'>) => (
  <SettingRow label={label}>
    <Input autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={label} className={field} value={value} onChange={(e) => onChange(e.target.value)} {...more} />
  </SettingRow>
)

/** What it does with originals, and where it puts them. */
function Role({ form, set, stored }: { form: Form; set: (more: Partial<Form>) => void; /** there is a secret already */ stored: boolean }) {
  const r2 = (more: Partial<R2>) => set({ r2: { ...form.r2, ...more } })
  return (
    <Group title={tr('desktop.kind')}>
      <Way on={form.kind === 'archive'} title={tr('desktop.kind-archive')} about={tr('desktop.kind-archive-about')} onClick={() => set({ kind: 'archive' })} />
      <Way on={form.kind === 'relay'} title={tr('desktop.kind-cloud')} about={tr('desktop.kind-cloud-about')} onClick={() => set({ kind: 'relay' })} />
      {form.kind === 'relay' && (
        <>
          <TextRow label={tr('desktop.copies')} inputMode="numeric" value={form.copies} onChange={(copies) => set({ copies })} />
          <SwitchRow
            label={
              <>
                {tr('desktop.files-r2')}
                <span className="block text-xs text-muted-foreground">{tr('desktop.files-r2-about')}</span>
              </>
            }
            checked={form.r2On}
            onChange={(r2On) => set({ r2On })}
          />
          {form.r2On && (
            <>
              <TextRow label={tr('desktop.r2-account')} value={form.r2.account} onChange={(account) => r2({ account })} />
              <TextRow label={tr('desktop.r2-bucket')} value={form.r2.bucket} onChange={(bucket) => r2({ bucket })} />
              <TextRow label={tr('desktop.r2-key')} value={form.r2.key} onChange={(key) => r2({ key })} />
              <TextRow label={tr('desktop.r2-secret')} type="password" placeholder={stored ? tr('archive.unchanged') : ''} value={form.r2.secret} onChange={(secret) => r2({ secret })} />
            </>
          )}
        </>
      )}
    </Group>
  )
}

/** The rest of what stands in the YAML file. */
function Advanced({ form, set }: { form: Form; set: (more: Partial<Form>) => void }) {
  const { doc, user } = useApp(), [open, setOpen] = useState(false)
  const people = [{ value: '', label: tr('desktop.as-nobody') }, ...(user ? [{ value: user, label: tr('desktop.as-me') }] : []), ...(form.as && form.as !== user ? [{ value: form.as, label: displayName(getThing(doc, form.as)) || form.as }] : [])]
  return (
    <Group>
      <ListRow onClick={() => setOpen(!open)} aria-expanded={open}>
        <RowText title={tr('desktop.advanced')} />
        <ChevronDown className={open ? 'size-4 rotate-180 text-muted-foreground' : 'size-4 text-muted-foreground'} />
      </ListRow>
      {open && (
        <>
          <TextRow label={tr('desktop.port')} inputMode="numeric" value={form.port} onChange={(port) => set({ port })} />
          {form.kind === 'archive' && <ChoiceRow label={tr('desktop.as')} value={form.as} options={people} onChange={(as) => set({ as })} />}
          {form.kind === 'archive' && <TextRow label={tr('desktop.ignore')} placeholder="*.tmp, Cache" value={form.ignore} onChange={(ignore) => set({ ignore })} />}
          <TextRow label={tr('desktop.apps')} value={form.apps} onChange={(apps) => set({ apps })} />
          <TextRow label={tr('desktop.certificate')} placeholder={tr('desktop.certificate-own')} value={form.cert} onChange={(cert) => set({ cert })} />
          {form.cert && <TextRow label={tr('desktop.certificate-key')} value={form.key} onChange={(key) => set({ key })} />}
          {form.kind === 'archive' && form.database === 'cloud' && (
            <SwitchRow
              label={
                <>
                  {tr('desktop.deletes')}
                  <span className="block text-xs text-muted-foreground">{tr('desktop.deletes-about')}</span>
                </>
              }
              checked={form.deletes}
              onChange={(deletes) => (!deletes || confirm(tr('desktop.deletes-confirm'))) && set({ deletes })}
            />
          )}
        </>
      )}
    </Group>
  )
}

/** `password`: for the server on this computer, which signs in by itself; only until it is saved. */
type Added = Known & { password: string }
/** Servers besides this computer, before anything is saved. */
function Servers({ list, main, onChange }: { list: Added[]; main?: Added; onChange: (list: Added[]) => void }) {
  const [adding, setAdding] = useState(false)
  return (
    <Group title={tr('syncOverview.servers')}>
      {list.map((s) => (
        <SyncRow
          key={s.url}
          on
          picture={s.kind === 'archive' ? <HardDrive className="size-5" /> : <Database className="size-5" />}
          title={s.name}
          sub={[s.url || location.origin, s.id && tr('servers.id', { id: s.id })].filter(Boolean).join('\n')}
          action={
            <Button type="button" variant="ghost" size="icon" title={tr('servers.forget', { name: s.name })} onClick={() => (onChange(list.filter((x) => x !== s)), void leave(s.url))}>
              <X />
            </Button>
          }
        >
          <UsedAt url={s.url} />
        </SyncRow>
      ))}
      <About>{main && list.length > 1 ? tr('desktop.servers-more', { name: main.name }) : tr('desktop.servers-about')}</About>
      {adding ? (
        <ServerForm first={list.some((s) => !s.url) ? '' : location.host} onFound={(s, password) => onChange([...list.filter((x) => x.url !== s.url && (!s.id || x.id !== s.id)), { ...s, password }])} onDone={() => setAdding(false)} />
      ) : (
        <AddRow label={tr('servers.add')} onClick={() => setAdding(true)} />
      )}
    </Group>
  )
}

/** What is set, with a button to save. `first`: nothing is set yet, and nobody is signed in. */
function DesktopForm({ state, first, onDone }: { state: DesktopState; first?: boolean; onDone: (since?: string) => void }) {
  const [form, setForm] = useState<Form>(() => (first ? { ...formOf(state), files: 'here' } : formOf(state))), [error, setError] = useState(''), [busy, setBusy] = useState(false), [made, setMade] = useState(false), [copied, setCopied] = useState(false), [asking, setAsking] = useState(false), [servers, setServers] = useState<Added[]>([]), id = useId()
  const set = (more: Partial<Form>) => (setForm((f) => ({ ...f, ...more })), setError(''))
  // the address book is that of the first cloud, or of the first server at all
  const main = servers.find((s) => s.kind === 'relay') ?? servers[0]
  const { report: r, settings } = state, here = form.files === 'here', local = first ? !main : here && form.database === 'local', wasLocal = isLocal(state)
  const cloud = first ? main && (main.url || location.origin) : urlOf(form.cloud || location.host), askCloud = !first && here && !local && (!r?.signedIn || cloud !== r.cloud), moves = !first && (local !== wasLocal || (here && !local && !!r?.cloud && cloud !== r.cloud))
  const choose = async () => {
    const folder = await desktop?.chooseFolder(form.folder)
    if (folder) set({ folder, files: 'here' })
  }
  const missing = here && !form.folder ? tr('desktop.folder-missing') : here && form.network && !form.password && !r?.password ? tr('desktop.password-missing') : !here && wasLocal ? tr('desktop.needs-here') : here && !local && !cloud ? tr('servers.address-wrong') : ''

  async function save() {
    if (moves && !(await canLeave())) return setError(tr('desktop.not-sent'))
    if (moves && local && !r?.whole) return setError(tr('desktop.not-whole'))
    if (here) {
      const word = first ? main?.password : askCloud ? form.cloudPassword : ''
      const change: Change = {
        folder: form.folder,
        name: form.name,
        database: local ? 'local' : 'cloud',
        network: String(form.network),
        kind: form.kind,
        copies: form.copies,
        files: form.kind === 'relay' && form.r2On ? 'r2' : 'folder',
        ...(form.kind === 'relay' && form.r2On ? { r2: form.r2 } : {}),
        ...(form.password ? { password: form.password } : {}),
        ...(cloud && !local ? { cloud } : {}),
        ...(word ? { 'cloud-password': word } : {}),
        // an older server does not say them
        ...(!first && r?.config ? { port: form.port, as: form.as, ignore: listOf(form.ignore), apps: [...new Set([location.origin, ...listOf(form.apps)])], https: form.cert ? { cert: form.cert, key: form.key } : null, ...(cloud === r.cloud ? { 'delete-in-cloud': String(form.deletes) } : {}) } : {}),
      }
      const why = await desktop!.setServer(change)
      if (why) return setError(why)
    } else if (settings.server) await desktop!.setApp({ server: false })
    if (moves) return startAnew()
    if (!first) return onDone()
    setUpDone()
    for (const { password: _, ...s } of servers) remember(s.url === main?.url ? strip(s) : s)
    // with an address book that is only here DesktopStart goes on
    if (!main) return onDone()
    const { password: _, ...known } = main
    signInTo(known)
    onDone(nowSignedIn())
  }
  const submit = async () => {
    if (missing) return setError(missing)
    setAsking(false)
    setBusy(true)
    await save().catch((err: Error) => setError(err.message)).finally(() => setBusy(false))
  }
  const ask = first ? { title: tr('desktop.no-server'), about: tr('desktop.no-server-about'), go: tr('desktop.no-server-go') } : local ? { title: tr('desktop.switch-here-title'), about: tr('desktop.switch-here-about'), go: tr('desktop.switch') } : { title: tr('desktop.switch-cloud-title'), about: tr('desktop.switch-cloud-about'), go: tr('desktop.switch') }
  const folder = (
    <SettingRow label={tr('archive.folder')}>
      <span className="truncate text-muted-foreground" title={form.folder}>
        {form.folder}
      </span>
      <Button type="button" variant="secondary" size="sm" onClick={() => void choose()}>
        {tr('archive.folder-choose')}
      </Button>
    </SettingRow>
  )
  return (
    <>
      <form
        id={id}
        className="contents"
        onSubmit={(e) => {
          e.preventDefault()
          if (!missing && (moves || (first && !main))) setAsking(true)
          else void submit()
        }}
      >
        {!first && (
          <>
            <Group title={tr('desktop.files')}>
              <Way on={here} title={tr('desktop.files-here')} about={tr('desktop.files-here-about')} onClick={() => (form.folder ? set({ files: 'here' }) : void choose())} />
              {here && folder}
              <Way on={!here} title={tr('desktop.files-cloud')} about={tr('desktop.files-cloud-about')} onClick={() => set({ files: 'cloud', database: 'cloud' })} />
            </Group>
            <Group title={tr('desktop.database')}>
              <Way on={!local} title={tr('desktop.database-cloud')} about={tr('desktop.database-cloud-about')} onClick={() => set({ database: 'cloud' })} />
              {here && !local && <TextRow label={tr('servers.address')} inputMode="url" value={form.cloud} onChange={(cloud) => set({ cloud })} />}
              {askCloud && (
                <SettingRow label={tr('archive.cloud-password')}>
                  <Input type="password" autoComplete="current-password" aria-label={tr('archive.cloud-password')} className={field} value={form.cloudPassword} onChange={(e) => set({ cloudPassword: e.target.value })} />
                </SettingRow>
              )}
              <Way on={local} title={tr('desktop.database-here')} about={tr('desktop.database-here-about')} onClick={() => set({ database: 'local', files: 'here' })} />
            </Group>
          </>
        )}
        {here && (
          <>
            <Group title={tr('desktop.this-computer')}>
              {first && folder}
              {first && (
                <SettingRow label={tr('desktop.database')}>
                  <span className="text-muted-foreground">{tr('desktop.database-here')}</span>
                </SettingRow>
              )}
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
            <Role form={form} set={set} stored={!!r?.config?.r2} />
            {!first && r?.config && <Advanced form={form} set={set} />}
          </>
        )}
      </form>
      {first && <Servers list={servers} main={main} onChange={(list) => (setServers(list), setError(''))} />}
      {error && (
        <Notice tone="danger" className="mx-3 mb-4">
          {error}
        </Notice>
      )}
      <div className="mx-3 mb-6">
        <Button type="submit" form={id} size="lg" className="h-11 w-full text-base" disabled={busy}>
          {busy && <Loader className="animate-spin" />}
          {tr('common.save')}
        </Button>
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{ask.title}</DialogTitle>
            <DialogDescription>{ask.about}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
              {first ? tr('common.back') : tr('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void submit()}>
              {ask.go}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
        {running && r.config?.kind !== 'relay' && act(tr('archive.scan'), 'scan')}
        {running && act(tr('archive.pause'), 'pause')}
        {(running || r.state === 'failed') && r.config && act(tr('archive.restart'), 'restart')}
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
        <DesktopForm key={`${saved} ${state.settings.server} ${state.report?.folder} ${state.report?.database} ${state.report?.name} ${state.report?.network} ${JSON.stringify(state.report?.config)}`} state={state} onDone={() => setSaved((n) => n + 1)} />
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
  const state = useDesktop(), [again, setAgain] = useState(isAgain), local = !again && !!state && isLocal(state), running = state?.report?.state === 'running'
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
  if (!isNew(state) && !local && !again) return login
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
          <DesktopForm state={state} first onDone={(since) => (setAgain(false), since && onDone(since))} />
        )}
      </div>
    </div>
  )
}
