import { useEffect, useId, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Database, HardDrive, Loader, TriangleAlert, X } from '@/components/icons'
import { textOfLine } from '@/archive/lines'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Change, DesktopState } from '@/desktop/bridge'
import { tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { endSplash } from '@/lib/splash'
import { desktop, isAgain, isLocal, isNew, hasAccount, linkedOf, setUpDone, signInHere, useDesktop } from '@/model/desktop'
import { MIN_PASSWORD } from '@/model/account'
import { lastMail, leave, nowSignedIn, type Login } from '@/model/door'
import { displayName, getThing } from '@/model/ops'
import { remember, signInTo, strip, type Known } from '@/model/servers'
import { useSignedOut } from '@/model/signedOut'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { areaName } from '@/model/areaNames'
import { ownArea } from '@/model/areas/files'
import { fileAreas } from '@/model/mediaStore'
import { areasToPick } from '@/model/areas/content'
import { areasIn } from '@/model/areas/list'
import { mayWrite } from '@/model/areas/rights'
import { RightIcon } from './AreaLine'
import { AreaSign } from './AreaSign'
import { ChoiceRow, SettingRow, SwitchRow } from './calendar/setting-row'
import { ClaudeKey } from './ClaudeKey'
import { AddRow, Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { Notice } from './Notice'
import { ServerSpace, type ServerRow } from './ServerList'
import { Addresses, ServerForm, UsedAt } from './Servers'
import { openServers } from './ServerSettings'
import { SortDialog } from './SortDialog'
import { SyncRow } from './SyncRow'

/*
 * The app for the computer: where the files are, where the address book is, and the server that runs
 * there. The same page is asked for the first time and later stands in the settings. Only in that app.
 */

/** One of several ways: a click takes it. */
const Way = ({ on, title, about, onClick }: { on: boolean; title: string; about: string; onClick: () => void }) => (
  <ListRow role="radio" aria-checked={on} onClick={onClick}>
    <RowText title={title}>
      <span className="block text-xs text-muted-foreground">{about}</span>
    </RowText>
    <Check className={on ? 'size-5 shrink-0 text-blue-600 dark:text-blue-400' : 'invisible size-5 shrink-0'} />
  </ListRow>
)
type Report = NonNullable<DesktopState['report']>
const About = ({ children }: { children: ReactNode }) => <p className="px-3 py-2.5 text-xs text-muted-foreground">{children}</p>
const field = 'h-9 min-w-0 flex-1 text-base md:text-sm'

type R2 = { account: string; bucket: string; key: string; secret: string; endpoint?: string }
type Form = { files: 'here' | 'cloud'; folder: string; database: 'cloud' | 'local'; /** the account at the cloud */ cloudMail: string; cloudPassword: string; name: string; /** the first account of this server */ mail: string; password: string; /** 'here', 'all' or one of the addresses of this computer */ host: string; kind: 'archive' | 'relay'; copies: string; r2On: boolean; r2: R2; port: string; ignore: string; apps: string; as: string; cert: string; key: string; deletes: boolean; /** only videos */ deletesVideos: boolean; /** the model that writes down what is said; '': none; undefined: as it is, it can also be changed under "KI" */ speech?: string; /** where what turns up in the folder goes; none: one's own area */ areas: string[] }
const formOf = ({ settings, report: r }: DesktopState): Form => ({
  files: settings.server ? 'here' : 'cloud',
  folder: r?.folder ?? '',
  database: r?.database ?? 'cloud',
  cloudMail: lastMail(),
  cloudPassword: '',
  name: r?.name ?? '',
  mail: '',
  password: '',
  host: !r?.network ? 'here' : (r.config?.host ?? 'all'),
  kind: r?.config?.kind ?? 'archive',
  copies: String(r?.config?.copies ?? 1),
  r2On: r?.config?.files === 'r2',
  r2: { account: '', bucket: '', key: '', secret: '', ...r?.config?.r2 },
  port: String(r?.port ?? 4748),
  ignore: (r?.config?.ignore ?? []).join(', '),
  apps: (r?.config?.apps ?? []).join(', '),
  as: r?.config?.as ?? '',
  areas: r?.config?.areas ?? [],
  cert: r?.config?.https?.cert ?? '',
  key: r?.config?.https?.key ?? '',
  deletes: !!r?.config?.deletes,
  deletesVideos: !!r?.config?.deletesVideos,
  speech: undefined,
})
const listOf = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)
const TextRow = ({ label, value, onChange, ...more }: { label: string; value: string; onChange: (v: string) => void } & Pick<React.ComponentProps<'input'>, 'type' | 'placeholder' | 'inputMode'>) => (
  <SettingRow label={label}>
    <Input autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={label} className={field} value={value} onChange={(e) => onChange(e.target.value)} {...more} />
  </SettingRow>
)

/** Where what turns up in the folder goes: only one's own area, until others are ticked. Nothing where there are no areas to choose from. */
function FolderAreas({ form, set }: { form: Form; set: (more: Partial<Form>) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  // one's own area is there from now on: it is the first choice
  useEffect(() => void ownArea(doc, user), [doc, user])
  const own = ownArea(doc, user, false), all = areasIn(doc).filter((a) => (mayWrite(doc, a.id) && areasToPick(doc, fileAreas()).some((x) => x.id === a.id)) || form.areas.includes(a.id))
  if (!own || all.length < 2) return null
  const now = form.areas.length ? form.areas : [own]
  return (
    <Group help="area-files" title={tr('desktop.folder-areas')}>
      {all.map((a) => {
        const on = now.includes(a.id)
        return <SwitchRow key={a.id} icon={<AreaSign colors={[a.color]} size="md" />} label={areaName(doc, a, user)} extra={a.right && <RightIcon right={a.right} />} checked={on} disabled={on && now.length < 2} onChange={(next) => set({ areas: next ? [...now, a.id] : now.filter((x) => x !== a.id) })} />
      })}
      <About>{tr('desktop.folder-areas-about')}</About>
    </Group>
  )
}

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

/** Which model writes down on this computer what is said in recordings; it is loaded when that is saved. */
function SpeechChoice({ chosen, speech: { models, now }, onChange }: { chosen: string; speech: NonNullable<Report['speech']>; onChange: (model: string) => void }) {
  if (!models.length) return null
  const state = (id: string) => (now?.model !== id ? tr('desktop.speech-size', { size: fmtBytes(models.find((m) => m.id === id)!.bytes) }) : now.state === 'ready' ? tr('desktop.speech-ready') : now.state === 'loading' ? tr('archive.speech-loading', { part: Math.round((now.part ?? 0) * 100) }) : tr(now.room ? 'archive.speech-no-room' : 'archive.speech-failed'))
  return (
    <Group help="recordings" title={tr('desktop.speech')}>
      <About>{tr('desktop.speech-about')}</About>
      <Way on={!chosen} title={tr('desktop.speech-off')} about={tr('desktop.speech-off-about')} onClick={() => onChange('')} />
      {models.map(({ id, name }) => (
        <Way key={id} on={chosen === id} title={name} about={`${ABOUT[id]?.() ?? ''} ${state(id)}`.trim()} onClick={() => onChange(id)} />
      ))}
    </Group>
  )
}
/** A newer server may have others. */
const ABOUT: Record<string, () => string> = { parakeet: () => tr('desktop.speech-parakeet'), whisper: () => tr('desktop.speech-whisper') }

const Act = ({ label, what }: { label: string; what: Parameters<NonNullable<typeof desktop>['do']>[0] }) => (
  <Button type="button" variant="secondary" size="sm" onClick={() => void desktop!.do(what)}>
    {label}
  </Button>
)
/** The rest of what stands in the YAML file. */
function Advanced({ form, set, local, running }: { local: boolean; running: boolean; form: Form; set: (more: Partial<Form>) => void }) {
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
          {form.kind === 'archive' && <ChoiceRow label={tr('desktop.as')} value={form.as} options={people} onChange={(as) => set({ as })} />}
          {form.kind === 'archive' && <TextRow label={tr('desktop.ignore')} placeholder="*.tmp, Cache" value={form.ignore} onChange={(ignore) => set({ ignore })} />}
          <TextRow label={tr('desktop.apps')} value={form.apps} onChange={(apps) => set({ apps })} />
          <TextRow label={tr('desktop.certificate')} placeholder={tr('desktop.certificate-own')} value={form.cert} onChange={(cert) => set({ cert })} />
          {form.cert && <TextRow label={tr('desktop.certificate-key')} value={form.key} onChange={(key) => set({ key })} />}
          {form.kind === 'archive' && !local && !form.deletes && (
            <SwitchRow
              label={
                <>
                  {tr('desktop.deletes-videos')}
                  <span className="block text-xs text-muted-foreground">{tr('desktop.deletes-videos-about')}</span>
                </>
              }
              checked={form.deletesVideos}
              onChange={(deletesVideos) => (!deletesVideos || confirm(tr('desktop.deletes-videos-confirm'))) && set({ deletesVideos })}
            />
          )}
          {form.kind === 'archive' && !local && (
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
          {running && (
            <div className="flex flex-wrap gap-2 px-3 py-2.5">
              {form.kind === 'archive' && <Act label={tr('archive.scan')} what="scan" />}
              <Act label={tr('archive.restart')} what="restart" />
            </div>
          )}
        </>
      )}
    </Group>
  )
}

/** `login`: for the server on this computer, which signs in by itself; only until it is saved. */
type Added = Known & { login: Login }
/** Servers besides this computer, before anything is saved. */
function Servers({ list, onChange }: { list: Added[]; onChange: (list: Added[]) => void }) {
  const [adding, setAdding] = useState(false)
  return (
    <Group help="servers" title={tr('syncOverview.servers')}>
      {list.map((s) => (
        <SyncRow
          key={s.url}
          on
          picture={s.kind === 'archive' ? <HardDrive className="size-5" /> : <Database className="size-5" />}
          title={s.name}
          sub={s.url || location.origin}
          id={s.id}
          action={
            <Button type="button" variant="ghost" size="icon" title={tr('servers.forget', { name: s.name })} onClick={() => (onChange(list.filter((x) => x !== s)), void leave(s.url))}>
              <X />
            </Button>
          }
        >
          <UsedAt url={s.url} />
        </SyncRow>
      ))}
      <About>{list.length > 1 ? tr('desktop.servers-more') : tr('desktop.servers-about')}</About>
      {adding ? (
        <ServerForm first={list.some((s) => !s.url) ? '' : location.host} onFound={(s, login) => onChange([...list.filter((x) => x.url !== s.url && (!s.id || x.id !== s.id)), { ...s, login }])} onDone={() => setAdding(false)} />
      ) : (
        <AddRow label={tr('servers.add')} onClick={() => setAdding(true)} />
      )}
    </Group>
  )
}

/** How the server on this computer stands, in one word if all is well, and what can be done about it. */
function Running({ r }: { r: Report }) {
  const out = useSignedOut().find((s) => s.link)
  const line = r.lines.find((l) => l.bad) ?? (r.state === 'running' ? undefined : r.lines[0]), bad = !!line?.bad
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
      {bad && <TriangleAlert className="size-4.5 shrink-0 text-amber-600" />}
      <span className="min-w-0 flex-1">
        {line ? textOfLine(line) : tr('desktop.running')}
        {r.why && <span className="block text-xs wrap-anywhere text-muted-foreground">{r.why}</span>}
      </span>
      <span className="flex flex-wrap gap-2">
        {out && (
          <Button type="button" size="sm" onClick={() => openServers(out.url)}>
            {tr('syncOverview.reconnect')}
          </Button>
        )}
        {r.state === 'running' && <Act label={tr('archive.pause')} what="pause" />}
        {r.state === 'paused' && <Act label={tr('archive.resume')} what="resume" />}
        {r.state === 'failed' && <Act label={tr('archive.restart')} what="restart" />}
        {r.state === 'no-database' && r.database === 'cloud' && <Act label={tr('archive.new-database')} what="new-database" />}
        {r.trusted === false && <Act label={tr('archive.trust')} what="trust" />}
      </span>
    </div>
  )
}

/** At which addresses other programs and devices get in, now. */
function Reach({ r }: { r: Report }) {
  if (!r.addresses?.length) return null
  // with and without https it is the same address: only the one browsers take
  const here = r.addresses.filter((a) => /\/\/localhost:/.test(a)).slice(0, 1), away = hasAccount(r) ? r.addresses.filter((a) => !/\/\/localhost:/.test(a)) : []
  return (
    <>
      <SettingRow label={tr('desktop.address-here')} className="items-start py-3">
        <Addresses list={here} />
      </SettingRow>
      {!!away.length && (
        <SettingRow label={tr('desktop.address-network')} className="items-start py-3">
          <Addresses list={away} />
        </SettingRow>
      )}
      <About>{tr('desktop.address-how')}</About>
    </>
  )
}

/** What is set, with a button to save. `first`: nothing is set yet, and nobody is signed in. */
function DesktopForm({ state, first, who, between, onDone }: { state: DesktopState; first?: boolean; /** who uses the app: the first account is theirs */ who?: { person: string; name: string }; /** below whether it runs */ between?: ReactNode; onDone: (since?: string) => void }) {
  const [form, setForm] = useState<Form>(() => (first ? { ...formOf(state), files: 'here' } : formOf(state))), [error, setError] = useState(''), [busy, setBusy] = useState(false), [asking, setAsking] = useState(false), [servers, setServers] = useState<Added[]>([]), id = useId()
  /** the folder somebody said yes to, and what goes on with a yes */
  const [sorted, setSorted] = useState(''), [sorting, setSorting] = useState<{ yes: () => void }>()
  const set = (more: Partial<Form>) => (setForm((f) => ({ ...f, ...more })), setError(''))
  // the window is signed in to the first cloud, or to the first server at all
  const main = servers.find((s) => s.kind === 'relay') ?? servers[0]
  const { report: r, settings } = state, here = form.files === 'here', local = first ? !main : isLocal(state), network = form.host !== 'here', changed = first || JSON.stringify(form) !== JSON.stringify(formOf(state))
  // the session at the server it is kept the same with is over
  const askCloud = !first && here && !local && !!r?.folder && !r.signedIn
  // with a cloud its accounts are good here, too
  const own = form.kind === 'relay' || !(first ? servers.some((s) => s.kind === 'relay') : r?.database === 'cloud' || linkedOf(state)?.some((s) => s.kind === 'relay')), asksAccount = network && own && !hasAccount(r)
  /** The one that is in use already is not asked about. */
  const asks = async (folder: string) => form.kind === 'archive' && sorted !== folder && (first || folder !== r?.folder || r.config?.kind === 'relay') && !!(await desktop?.asksToSort?.(folder))
  const choose = async () => {
    const folder = await desktop?.chooseFolder(form.folder)
    if (!folder) return
    const take = () => set({ folder, files: 'here' })
    if (!(await asks(folder))) return take()
    setSorting({ yes: () => (setSorted(folder), take()) })
  }
  const missing = here && !form.folder ? tr('desktop.folder-missing') : here && asksAccount && (!form.mail.trim() || form.password.length < MIN_PASSWORD) ? tr('desktop.account-missing', { n: MIN_PASSWORD }) : !here && local ? tr('desktop.needs-here') : ''

  async function save(sort: boolean) {
    if (here) {
      const login = first ? main?.login : askCloud && form.cloudPassword ? { mail: form.cloudMail, password: form.cloudPassword } : undefined
      const change: Change = {
        folder: form.folder,
        ...(sort ? { sort: 'true' } : {}),
        name: form.name,
        database: local ? 'local' : 'cloud',
        network: String(network),
        host: form.host === 'all' || !network ? '' : form.host,
        port: form.port,
        kind: form.kind,
        copies: form.copies,
        files: form.kind === 'relay' && form.r2On ? 'r2' : 'folder',
        ...(form.kind === 'relay' && form.r2On ? { r2: form.r2 } : {}),
        ...(asksAccount ? { mail: form.mail.trim(), password: form.password, ...(who ? { person: who.person, 'person-name': who.name } : {}) } : {}),
        ...(main ? { cloud: main.url || location.origin } : {}),
        ...(login ? { 'cloud-mail': login.mail, 'cloud-password': login.password } : {}),
        // an older server does not say them
        ...(!first && r?.config ? { as: form.as, areas: form.areas, ignore: listOf(form.ignore), apps: [...new Set([location.origin, ...listOf(form.apps)])], https: form.cert ? { cert: form.cert, key: form.key } : null, 'delete-in-cloud': form.deletes ? 'true' : form.deletesVideos ? 'videos' : 'false' } : {}),
        ...(r?.speech && form.speech !== undefined ? { speech: form.speech } : {}),
      }
      const why = await desktop!.setServer(change)
      if (why) return setError(why)
      // everything is kept the same with the others, too
      for (const other of first ? servers.filter((x) => x !== main) : []) {
        const not = await desktop!.setServer({ folder: form.folder, server: other.url || location.origin, 'server-mail': other.login.mail, 'server-password': other.login.password })
        if (not) return setError(`${other.name}: ${not}`)
      }
    } else if (settings.server) await desktop!.setApp({ server: false })
    if (!first) return onDone()
    setUpDone()
    for (const { login: _, ...s } of servers) remember(s.url === main?.url ? strip(s) : s)
    // with an address book that is only here DesktopStart goes on
    if (!main) return onDone()
    const { login: _, ...known } = main
    signInTo(known)
    onDone(nowSignedIn())
  }
  const submit = async (yes = sorted === form.folder) => {
    if (missing) return setError(missing)
    setAsking(false)
    if (here && !yes && (await asks(form.folder))) return setSorting({ yes: () => (setSorted(form.folder), void submit(true)) })
    setBusy(true)
    await save(yes && form.kind === 'archive').catch((err: Error) => setError(err.message)).finally(() => setBusy(false))
  }
  const hosts = [{ value: 'here', label: tr('desktop.host-here') }, { value: 'all', label: tr('desktop.host-all') }, ...[...new Set([...(r?.ips ?? []), ...(['here', 'all'].includes(form.host) ? [] : [form.host])])].map((ip) => ({ value: ip, label: tr('desktop.host-one', { ip }) }))]
  const folder = (
    <SettingRow label={tr('archive.folder')}>
      <span className="truncate text-muted-foreground" title={form.folder}>
        {form.folder}
      </span>
      {!first && r?.folder && r.folder === form.folder && r.state !== 'no-folder' && <Act label={tr('archive.folder-show')} what="show-folder" />}
      <Button type="button" variant="secondary" size="sm" onClick={() => void choose()}>
        {first || !form.folder ? tr('archive.folder-choose') : tr('desktop.folder-change')}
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
          if (!missing && first && !main) setAsking(true)
          else void submit()
        }}
      >
        {!first && (
          <Group>
            <SwitchRow
              label={
                <>
                  {tr('desktop.server-on')}
                  {!here && <span className="block text-xs text-muted-foreground">{tr('desktop.server-on-about')}</span>}
                </>
              }
              checked={here}
              onChange={(on) => set({ files: on ? 'here' : 'cloud' })}
            />
            {here && settings.server && r && <Running r={r} />}
          </Group>
        )}
        {between}
        {here && (
          <>
            <Group title={tr('desktop.place')}>
              {folder}
              <SettingRow label={tr('desktop.database')}>
                <span className="text-muted-foreground">{first || r?.database !== 'cloud' ? tr('desktop.database-here') : tr('archive.cloud')}</span>
              </SettingRow>
              {askCloud && (
                <>
                  <TextRow label={tr('common.email')} type="email" value={form.cloudMail} onChange={(cloudMail) => set({ cloudMail })} />
                  <TextRow label={tr('archive.cloud-password')} type="password" value={form.cloudPassword} onChange={(cloudPassword) => set({ cloudPassword })} />
                </>
              )}
            </Group>
            <Group title={tr('desktop.access')}>
              <SettingRow label={tr('archive.name')}>
                <Input aria-label={tr('archive.name')} className={field} value={form.name} onChange={(e) => set({ name: e.target.value })} />
              </SettingRow>
              <ChoiceRow label={tr('desktop.host')} value={form.host} options={hosts} onChange={(host) => set({ host })} />
              {asksAccount ? (
                <>
                  <About>{tr('desktop.account-about')}</About>
                  <TextRow label={tr('common.email')} type="email" value={form.mail} onChange={(mail) => set({ mail })} />
                  <TextRow label={tr('common.password')} type="password" value={form.password} onChange={(password) => set({ password })} />
                </>
              ) : (
                network && <About>{tr(own ? 'desktop.account-own' : 'desktop.account-cloud')}</About>
              )}
              <TextRow label={tr('desktop.port')} inputMode="numeric" value={form.port} onChange={(port) => set({ port })} />
              {!first && settings.server && r && <Reach r={r} />}
            </Group>
          </>
        )}
        {here && (
          <>
            <Role form={form} set={set} stored={!!r?.config?.r2} />
            {!first && r?.speech && <SpeechChoice chosen={form.speech ?? r.speech.model ?? ''} speech={r.speech} onChange={(speech) => set({ speech: speech === (r.speech!.model ?? '') ? undefined : speech })} />}
            {!first && r?.config && form.kind === 'archive' && <FolderAreas form={form} set={set} />}
            {!first && r?.config && <Advanced form={form} set={set} local={local && !linkedOf(state)?.some((x) => x.url === r.cloud)} running={r.state === 'running'} />}
          </>
        )}
      </form>
      {first && <Servers list={servers} onChange={(list) => (setServers(list), setError(''))} />}
      {error && (
        <Notice tone="danger" className="mx-3 mb-4">
          {error}
        </Notice>
      )}
      {changed && (
        <div className="sticky bottom-(--end,0px) z-10 bg-linear-to-t from-muted from-70% px-3 pt-4 pb-3">
          <Button type="submit" form={id} size="lg" className="h-11 w-full text-base" disabled={busy}>
            {busy && <Loader className="animate-spin" />}
            {tr('common.save')}
          </Button>
        </div>
      )}
      <SortDialog open={!!sorting} onNo={() => setSorting(undefined)} onYes={() => (setSorting(undefined), sorting!.yes())} />
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr('desktop.no-server')}</DialogTitle>
            <DialogDescription>{tr('desktop.no-server-about')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
              {tr('common.back')}
            </Button>
            <Button type="button" onClick={() => void submit()}>
              {tr('desktop.no-server-go')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The server on this computer: whether it runs, how much is on it, and everything that was asked when it was set up. */
export function ComputerPage({ state, row }: { state: DesktopState; row: ServerRow }) {
  const [saved, setSaved] = useState(0), { doc, user } = useApp(), who = user ? { person: user, name: displayName(getThing(doc, user)) } : undefined
  return (
    // begins anew with what is set once the server said it
    <DesktopForm key={`${saved} ${state.settings.server} ${state.report?.folder} ${state.report?.database} ${state.report?.name} ${state.report?.network} ${JSON.stringify(state.report?.config)}`} state={state} who={who} between={state.settings.server && <><ServerSpace row={row} />{row.url !== undefined && <ClaudeKey url={row.url} />}</>} onDone={() => setSaved((n) => n + 1)} />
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
            {state.report && (
              <Group title={tr('desktop.status')}>
                <Running r={state.report} />
              </Group>
            )}
          </>
        ) : (
          <DesktopForm state={state} first onDone={(since) => (setAgain(false), since && onDone(since))} />
        )}
      </div>
    </div>
  )
}
