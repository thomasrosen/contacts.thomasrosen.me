import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ask, onServer, serverState } from '@/browser/page'
import { AppWindow, ArrowDown, ArrowUp, ChevronRight, Database, HardDrive, Info, Loader, type IconType } from '@/components/icons'
import { textOfLine } from '@/archive/lines'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { number, tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { desktop, isLocal, isSame, linkedOf, signInFromHere, stopSync, syncWith, unlink, useDesktop } from '@/model/desktop'
import { askMain, leave, usedAt, type Login } from '@/model/door'
import { LIMITS } from '@/model/mediaKeep'
import { forgetServer, knownServers, mainServer, onServers, remember, strip, type Known } from '@/model/servers'
import { lookThere, useSignedOut, useThere, watchThere, type SignedOut } from '@/model/signedOut'
import { localStorageUse, serverStorageUse, type LocalStorage } from '@/model/storage'
import { setStorageLimit, storageLimit } from '@/model/storageLimit'
import { bytesOf } from '@/server/size'
import type { Archived, ServerInfo, Used } from '@/server/homes'
import type { SessionInfo } from '@/server/sessions'
import { compare, VERSION } from '@/version'
import { ClaudeKey } from './ClaudeKey'
import { fmtTime } from './Fields'
import { AddRow, Group } from './Grouped'
import { Notice } from './Notice'
import { ListRow, RowLine, RowText } from './ListRow'
import { Addresses, BIG_LIMITS, enterAt, hostOf, LimitRow, LoginForm } from './Servers'
import { useAllowed } from './ServerRequests'
import { StorageUse, type StoragePart } from './StorageBar'
import { SyncPicture, SyncRow } from './SyncRow'

const onState = (f: () => void) => onServer('state', f)
const ICONS = { archive: HardDrive, relay: Database, device: AppWindow }
/** Asked again every so often, as long as it is looked at. */
function useAsked<T>(f: () => Promise<T | undefined>, ms = 15_000, about?: unknown): [T | undefined, () => void] {
  const [now, setNow] = useState<T>(), [n, setN] = useState(0)
  useEffect(() => {
    let on = true
    const look = () => void f().then((x) => on && x !== undefined && setNow(x), () => {})
    look()
    const timer = setInterval(look, ms)
    return () => {
      on = false
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, about])
  return [now, () => setN((x) => x + 1)]
}
const json = async <T,>(path: string): Promise<T | undefined> => {
  const res = await ask(path)
  return res.ok ? ((await res.json()) as T) : undefined
}

/** Why nothing is exchanged with a server of this version. */
export const misfit = (version: string | undefined) => {
  const fit = version ? compare(version) : 'fits'
  return fit === 'fits' ? undefined : tr(fit === 'newer' ? 'servers.newer' : 'servers.outdated')
}
/** Originals that are on no archive yet, in words. */
export function useMissing() {
  const [all] = useAsked(() => json<Archived>('/media/archived')), [told] = useAsked(() => json<ServerInfo[]>('/media/servers'))
  return all?.missing && told?.some((s) => s.kind === 'archive') ? tr('archive.n-missing', { n: number(all.missing), size: fmtBytes(all.missingBytes) }) : ''
}
type Space = { parts: Partial<Record<StoragePart, number>>; free?: number }
const spaceOf = (used: Used | undefined): Space | undefined => {
  if (!used) return undefined
  const { free, most: _, ...parts } = used
  return { parts, free }
}
const total = (s: Space | undefined) => (s ? Object.values(s.parts).reduce((n, x) => n + x, 0) : 0)

/** One place where the address book or originals are, whatever is known about it. */
export type ServerRow = {
  /** in the list: the same as long as it is shown */
  key: string
  /** this browser, or the server on this computer */
  own?: 'browser' | 'computer'
  id?: string
  /** where it can be asked, if somebody is signed in there; '': where the app comes from */
  url?: string
  name: string
  icon: IconType
  /** connected or not */
  on: boolean
  /** more than that: it still loads, or waits for a yes */
  note?: string
  /** what belongs to it but is no fault */
  about?: string
  fault?: string
  seen?: number
  addresses: string[]
  version?: string
  space?: Space
  /** how much it may take */
  limit?: { most?: number; limits: number[]; set: (bytes: number) => void }
  /** what is still to be done: `sync` with it, or `connect` to it. Both ask for the address and the account there. `again`: only for the account */
  todo?: 'sync' | 'connect' | 'again'
  /** signed out there: who, and at which address */
  out?: SignedOut
  /** nothing is exchanged any more */
  leave?: () => void
}

/** How much the servers take that somebody signed in to, asked from each of them. */
function useSpaces(urls: string[]) {
  const [now, setNow] = useState<Record<string, Used>>({}), key = urls.join(' ')
  useEffect(() => {
    let on = true
    for (const url of key.split(' ').filter(Boolean)) void usedAt(url).then((u) => on && u && setNow((all) => ({ ...all, [url]: u })), () => {})
    return () => void (on = false)
  }, [key])
  return now
}

/** Where the address book and the originals are: this computer, this browser, the server it is kept the same with, and the archives. */
export function useServers() {
  const state = useSyncExternalStore(onState, serverState), known = useSyncExternalStore(onServers, knownServers)
  // in the app for the computer: the servers its own one is kept the same with
  const mine = useDesktop(), linked = linkedOf(mine), report = mine?.settings.server ? mine.report : undefined, [joining, setJoining] = useState<Joining>()
  const [local, setLocal] = useState<LocalStorage>()
  useEffect(() => {
    let on = true
    void localStorageUse().then((x) => on && setLocal(x), () => {})
    return () => void (on = false)
  }, [])
  const [used] = useAsked(async () => (await serverStorageUse())?.used, 60_000)
  const [told] = useAsked(() => json<ServerInfo[]>('/media/servers'))
  const there = useThere(), signedOut = useSignedOut()
  useEffect(() => watchThere(15_000), [])
  const main = mainServer(), mainId = state?.main ?? main.id, others = known.filter((s) => !isSame(s, { url: main.url, id: mainId }))
  const spaces = useSpaces(others.filter((s) => s.signedIn && there[s.url]?.there !== false).map((s) => s.url))
  const linkOf = (s: { url: string; id?: string }) => linked?.find((l) => isSame(l, s))
  /** Another server than the one on this computer, and not kept the same with it yet. */
  const apart = (s: { url: string; id?: string }) => !!linked && s.id !== report?.id && !linkOf(s)
  const mainAt = { url: main.url, id: mainId }
  const outAt = (s: { url: string; id?: string }) => signedOut.find((o) => isSame(o, s))
  const archives = (told ?? []).filter((s) => s.kind === 'archive' && s.id !== mainId)
  const all: { id: string; info?: ServerInfo; at?: Known }[] = [
    ...archives.map((info) => ({ id: info.id, info, at: others.find((o) => o.id === info.id) })),
    ...others.filter((o) => !archives.some((s) => s.id === o.id)).map((at) => ({ id: at.id ?? at.url, at })),
    // those this window was never signed in to
    ...(linked ?? []).filter((l) => ![mainAt, ...others, ...archives.map((a) => ({ id: a.id, url: a.id }))].some((x) => isSame(l, x))).map(({ url, id, name, kind }) => ({ id: id ?? url, at: { url, id, name, kind } })),
  ]
  const disconnect = (s: Known) => {
    // an archive the cloud knows is still in the list; another one is remembered for the next time
    if (archives.some((a) => a.id === s.id)) forgetServer(s.url)
    else remember(strip(s))
    void leave(s.url)
  }
  const waits = (link: { asked?: boolean } | undefined) => (link?.asked ? { note: tr('servers.asked'), about: tr('desktop.sync-asked') } : {})
  const rows: ServerRow[] = !state
    ? []
    : [
        { key: 'browser', own: 'browser', id: state.own, name: tr('syncOverview.this-browser'), icon: AppWindow, on: true, addresses: [], version: VERSION, space: local, limit: { most: storageLimit(), limits: LIMITS, set: (n) => void setStorageLimit(n).then(() => localStorageUse()).then(setLocal, () => {}) } },
        ...state.peers.map((p): ServerRow => {
          const link = linkOf(mainAt), todo = apart(mainAt), out = outAt(mainAt)
          return {
            key: p.id,
            id: mainId,
            ...(out ? {} : { url: main.url }),
            name: p.name,
            icon: ICONS[p.kind],
            on: p.connected && !out,
            ...(p.connected && !p.loaded ? { note: tr('syncOverview.server-loading', { part: Math.round(p.part * 100) }) } : waits(link)),
            fault: misfit(p.version) ?? (p.rejected || out ? tr('transfer.password') : todo ? tr('desktop.sync-not') : undefined),
            seen: p.lastSyncAt ?? undefined,
            addresses: [main.url || location.origin],
            version: p.version,
            space: spaceOf(used),
            ...(out ? { todo: 'again', out } : todo ? { todo: 'sync' } : {}),
            ...(link ? { leave: () => setJoining({ stop: { ...main, ...mainAt, name: p.name }, main: !isLocal(mine!) }) } : {}),
          }
        }),
        ...all.map(({ id, info, at }): ServerRow => {
          const kind = info?.kind ?? at!.kind, name = info?.name ?? at!.name, now = at?.signedIn ? there[at.url] : undefined
          const link = linkOf({ id, url: at?.url ?? id }), wanted = apart({ id, url: at?.url ?? id }), own = !!report?.id && id === report.id, out = own ? undefined : outAt({ id, url: at?.url ?? id })
          const every = [...(at ? [now?.url ?? at.url] : []), ...(info?.at ?? [])]
          return {
            key: id,
            id: info?.id ?? at?.id,
            ...(at?.signedIn && !out ? { url: at.url } : {}),
            name,
            icon: ICONS[kind],
            on: out ? false : now ? !!now.there : (link?.connected ?? (!!link && !at?.signedIn)),
            ...waits(link),
            ...(info?.frees ? { about: tr(info.frees === 'videos' ? 'servers.frees-videos' : 'servers.frees') } : {}),
            fault: misfit(now?.version) ?? (now?.there === false || out ? tr('transfer.password') : wanted ? tr('desktop.sync-not') : undefined),
            seen: info?.seenAt,
            addresses: every.filter((a, i) => every.findIndex((b) => hostOf(b) === hostOf(a)) === i),
            version: now?.version,
            // what it says itself is newer than what the cloud has heard
            space: spaceOf((at && spaces[at.url]) ?? info?.used),
            ...(own ? {} : out ? { todo: 'again', out } : wanted ? { todo: 'sync' } : link || (at?.signedIn && now?.there !== false) ? {} : { todo: 'connect' }),
            // also while it is signed out: then this is the other way to end that
            ...(own ? {} : link ? { leave: () => setJoining({ stop: { name, kind, id, ...at, url: link.url } }) } : at?.signedIn ? { leave: () => disconnect(at) } : {}),
          }
        }),
      ]
  /**
   * Signs in at a server, wherever that is missing: in this window, and in the server on this computer. `out`: it was
   * signed out there, so its address is known. '' when it is connected, or why not; nothing when more is asked first.
   */
  const connect = async (login: Login, address: string, out?: SignedOut): Promise<string | void> => {
    let link = out?.link
    if (!out || out.page) {
      const found = await enterAt(out?.url ?? address, login)
      if (typeof found === 'string') return found
      if (apart(found)) return setJoining({ server: found, login })
      remember(found)
      link ??= outAt(found)?.link
    }
    const why = link ? await signInFromHere(link, login) : ''
    await lookThere()
    return why
  }
  if (mine) {
    // always first, also while nothing runs there
    const i = report?.id ? rows.findIndex((r) => r.id === report.id) : -1, [found] = i < 0 ? [] : rows.splice(i, 1)
    const counted = report?.lines.find((l) => l.key === 'archive.n-files-all' || l.key === 'archive.n-files')?.values?.size
    // where it is signed out stands at that server
    const bad = report?.lines.find((l) => l.bad && l.key !== 'archive.cloud-rejected')
    rows.unshift({
      ...found,
      key: 'computer',
      own: 'computer',
      id: report?.id,
      name: report?.name || tr('desktop.this-computer'),
      icon: HardDrive,
      on: report?.state === 'running',
      note: !report ? tr('desktop.server-off') : report.state === 'running' ? undefined : report.lines[0] && textOfLine(report.lines[0]),
      fault: bad ? textOfLine(bad) : undefined,
      todo: undefined,
      addresses: report?.addresses ?? [],
      version: mine.version,
      space: found?.space ?? (counted ? { parts: { originals: counted } } : undefined),
      ...(report?.config ? { limit: { most: bytesOf(report.config.maxStorage), limits: BIG_LIMITS, set: (n) => void desktop!.setServer({ folder: report.folder, 'max-storage': Number.isFinite(n) ? String(n) : '' }) } } : {}),
    })
  }
  return {
    rows,
    /** the first one a server on this computer could be kept the same with */
    first: linked && !linked.length ? location.host : '',
    connect,
    /** what is asked before anything is joined or ended */
    dialog: joining && <JoinDialog what={joining} onStopped={disconnect} onClose={() => setJoining(undefined)} />,
  }
}
type Servers = ReturnType<typeof useServers>

/** The account at a server that is not connected (yet), or signed out. */
const Connect = ({ row: r, servers, onDone }: { row: ServerRow; servers: Servers; onDone: () => void }) => (
  <LoginForm address={r.todo === 'sync' || r.todo === 'connect' ? hostOf(r.addresses[0] ?? '') : undefined} name={r.name} label={todoLabel(r)} go={(login, address) => servers.connect(login, address, r.out)} onDone={onDone} />
)
const todoLabel = (r: ServerRow) => tr(r.todo === 'sync' ? 'desktop.sync' : r.todo === 'connect' ? 'servers.connect' : 'syncOverview.reconnect')

/** Everything about each: whether it is connected, how much it holds, what tells it apart, and what is to be done right there. Settings are on its page. */
export function ServerList({ servers, again, onOpen }: { servers: Servers; /** where somebody is signed out: asks for the password at once */ again?: string; onOpen: (key: string) => void }) {
  const { rows, first, connect } = servers, [allowed, answer] = useAllowed(), [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(''), wanted = again && rows.find((r) => r.out?.url === again)?.key
  // it stays open when it is not signed out any more, to say so
  useEffect(() => void (wanted && setAsking(wanted)), [wanted])
  return (
    <Group help="servers" title={tr('syncOverview.servers')}>
      {rows.map((r) => {
        const Icon = r.icon, full = total(r.space)
        const sub = [r.own === 'computer' && r.name !== tr('desktop.this-computer') && tr('desktop.this-computer'), !r.fault && (r.note ?? tr(r.own === 'computer' ? 'desktop.running' : r.on ? 'servers.on' : 'servers.off')), r.seen && tr('servers.last-there', { when: fmtTime(r.seen) })].filter(Boolean).join(' · ')
        return (
          <div key={r.key} data-server={r.key}>
            <div className="flex items-center gap-2 pr-3">
              <ListRow onClick={() => onOpen(r.key)} className="min-w-0 flex-1 py-2.5 pr-0">
                <SyncPicture on={r.on}>
                  <Icon className="size-5" />
                </SyncPicture>
                <RowText title={r.name}>
                  {r.fault && <span className="block text-xs text-amber-700 dark:text-amber-400">{r.fault}</span>}
                  <RowLine wrap>{sub}</RowLine>
                </RowText>
                {!r.todo && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
              </ListRow>
              {r.todo && asking !== r.key && (
                <Button size="sm" onClick={() => setAsking(r.key)}>
                  {todoLabel(r)}
                </Button>
              )}
            </div>
            {asking === r.key && <Connect row={r} servers={servers} onDone={() => setAsking('')} />}
            <div className="grid gap-2 pr-3 pb-3 pl-16 text-xs">
              {!!full && <StorageUse brief {...r.space!} />}
              <ServerIs row={r} />
            </div>
          </div>
        )
      })}
      {allowed.filter((a) => !a.ok).map((a) => {
        const Icon = ICONS[a.kind], say = (ok: boolean) => void answer(a, ok).catch((err: Error) => alert(err.message))
        return (
          <SyncRow
            key={`? ${a.id}`}
            picture={<Icon className="size-5" />}
            title={a.name}
            sub={tr(a.ok === undefined ? 'servers.ask-waits' : 'servers.ask-declined')}
            action={
              <span className="flex gap-1">
                {a.ok === undefined && (
                  <Button variant="ghost" size="sm" onClick={() => say(false)}>
                    {tr('servers.ask-no')}
                  </Button>
                )}
                <Button size="sm" onClick={() => say(true)}>
                  {tr('servers.ask-yes')}
                </Button>
              </span>
            }
          />
        )
      })}
      {adding ? <LoginForm address={first} label={tr('servers.save-connect')} go={connect} onDone={() => setAdding(false)} /> : <AddRow label={tr('servers.add')} onClick={() => setAdding(true)} />}
    </Group>
  )
}

/** How much is on it, and how much there may be. */
export const ServerSpace = ({ row: { space, limit } }: { row: Pick<ServerRow, 'space' | 'limit'> }) =>
  (!!total(space) || limit) && (
    <Group title={tr('servers.space')}>
      {!!total(space) && (
        <div className="px-3 pt-1.5 pb-3">
          <StorageUse {...space!} />
        </div>
      )}
      {limit && <LimitRow {...limit} />}
    </Group>
  )

/** What tells it apart from others: address, version, ID. */
export function ServerIs({ row: r }: { row: Pick<ServerRow, 'addresses' | 'version' | 'id'> }) {
  // with and without https it is the same address
  const addresses = r.addresses.filter((a) => !(a.startsWith('http:') && r.addresses.includes(a.replace(/^http:/, 'https:'))))
  const facts: [string, ReactNode][] = [
    ...(addresses.length ? [[tr('common.address'), <Addresses list={addresses} />] as [string, ReactNode]] : []),
    ...(r.version ? [[tr('servers.version'), <span className="tabular-nums select-text">{r.version}</span>] as [string, ReactNode]] : []),
    ...(r.id ? [['ID', <span className="font-mono select-text">{r.id}</span>] as [string, ReactNode]] : []),
  ]
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt>{label}</dt>
          <dd className="flex min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** What can be set for one server but the one on this computer, which has settings of its own (DesktopSettings.tsx). */
export function ServerPage({ row: r, servers }: { row: ServerRow; servers: Servers }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Group>
        <div className="flex items-center gap-3 px-3 py-2.5">
          <span className="min-w-0 flex-1 text-sm">
            {r.fault ?? r.note ?? tr(r.on ? 'servers.on' : 'servers.off')}
            {(r.about || r.own === 'browser') && <span className="block text-xs text-muted-foreground">{r.about ?? tr('syncOverview.this-browser-about')}</span>}
          </span>
          {r.todo && !asking && (
            <Button size="sm" onClick={() => setAsking(true)}>
              {todoLabel(r)}
            </Button>
          )}
        </div>
        {asking && <Connect row={r} servers={servers} onDone={() => setAsking(false)} />}
      </Group>
      <ServerSpace row={r} />
      {r.url !== undefined && <ClaudeKey url={r.url} />}
      {r.leave && (
        <Group>
          <ListRow className="py-3 text-sm text-destructive" onClick={r.leave}>
            {tr('servers.disconnect', { name: r.name })}
          </ListRow>
        </Group>
      )}
    </>
  )
}

/** `main`: the address book of this window is there, it will be the one on this computer. */
type Joining = { server: Known; login: Login } | { stop: Known; main?: boolean }
/** Asks before the address book on this computer and that of a server become one, or go their own ways again. */
function JoinDialog({ what, onStopped, onClose }: { what: Joining; onStopped: (s: Known) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), stop = 'stop' in what ? what.stop : undefined, here = 'stop' in what && what.main
  const go = async () => {
    setBusy(true)
    const why = await ('server' in what ? syncWith(what.server, what.login) : here ? stopSync() : unlink(what.stop)).catch((err: Error) => err.message)
    setBusy(false)
    if (why) return setError(why)
    if (stop && !here) onStopped(stop)
    onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{'server' in what ? tr('desktop.sync-title', { name: what.server.name }) : here ? tr('desktop.switch-here-title') : tr('desktop.sync-stop-title', { name: what.stop.name })}</DialogTitle>
          <DialogDescription>{'server' in what ? tr('desktop.sync-adds') : here ? tr('desktop.switch-here-about') : tr('desktop.sync-stop-about')}</DialogDescription>
        </DialogHeader>
        {'server' in what && (
          <>
            <ul className="grid gap-2.5 text-sm">
              <li className="flex gap-2.5">
                <ArrowDown className="mt-0.5 size-4 shrink-0 text-green-600 dark:text-green-400" /> {tr('desktop.sync-from', { name: what.server.name })}
              </li>
              <li className="flex gap-2.5">
                <ArrowUp className="mt-0.5 size-4 shrink-0 text-blue-600 dark:text-blue-400" /> {tr('desktop.sync-to', { name: what.server.name })}
              </li>
            </ul>
            <p className="flex gap-2.5 text-xs text-muted-foreground">
              <Info className="size-4 shrink-0" /> {tr('desktop.sync-final')}
            </p>
          </>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {tr('common.cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void go()}>
            {busy && <Loader className="animate-spin" />}
            {'server' in what ? tr('desktop.sync-start') : here ? tr('desktop.switch') : tr('desktop.sync-stop')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Every browser and archive that is signed in to the same server, each with a session of its own. */
export function SignedIn() {
  const [list, again] = useAsked(async () => {
    const res = await askMain('/api/sessions')
    return res.ok ? ((await res.json()) as SessionInfo[]) : undefined
  }, 60_000)
  if (!list?.length) return null
  const end = async ({ id, name }: SessionInfo) => {
    if (!confirm(tr('servers.sign-out-confirm', { name }))) return
    await askMain('/api/session/end', { method: 'POST', body: JSON.stringify({ id }), headers: { 'content-type': 'application/json' } })
    again()
  }
  return (
    <Group>
      {list.map((s) => {
        const Icon = s.kind === 'archive' ? HardDrive : AppWindow
        return (
          <SyncRow
            key={s.id}
            picture={<Icon className="size-5" />}
            title={s.name}
            sub={s.own ? tr('syncOverview.this-browser') : tr('servers.last-there', { when: fmtTime(s.used) })}
            action={
              !s.own && (
                <Button variant="secondary" size="sm" onClick={() => void end(s)}>
                  {tr('settings.sign-out')}
                </Button>
              )
            }
          />
        )
      })}
    </Group>
  )
}
