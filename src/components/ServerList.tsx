import { useEffect, useState, useSyncExternalStore } from 'react'
import { ask, onServer, serverState } from '@/browser/page'
import { AppWindow, ArrowDown, ArrowUp, Database, HardDrive, Info, Loader, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { number, tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { desktop, isLocal, isSame, linkedOf, stopSync, syncWith, unlink, useDesktop } from '@/model/desktop'
import { askMain, leave } from '@/model/door'
import { LIMITS } from '@/model/mediaKeep'
import { forgetServer, knownServers, mainServer, onServers, remember, strip, type Known } from '@/model/servers'
import { localStorageUse, serverStorageUse, type LocalStorage } from '@/model/storage'
import { setStorageLimit, storageLimit } from '@/model/storageLimit'
import { bytesOf } from '@/server/size'
import type { Archived, ServerInfo, Used } from '@/server/homes'
import type { SessionInfo } from '@/server/sessions'
import { compare, VERSION } from '@/version'
import { fmtTime } from './Fields'
import { AddRow, Group } from './Grouped'
import { Notice } from './Notice'
import { BIG_LIMITS, hostOf, LimitButton, ServerForm, UsedAt, UsedBy } from './Servers'
import { useAllowed } from './ServerRequests'
import { StorageUse } from './StorageBar'
import { SyncRow } from './SyncRow'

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

type There = Record<string, { there?: boolean; url: string; version?: string }>
const lines = (...text: (string | false | undefined | 0)[]) => text.filter(Boolean).join('\n')
const versionLine = (version: string | undefined) => version && tr('changelog.version', { version })
/** Why nothing is exchanged with a server of this version. */
const misfit = (version: string | undefined) => {
  const fit = version ? compare(version) : 'fits'
  return fit === 'fits' ? undefined : tr(fit === 'newer' ? 'servers.newer' : 'servers.outdated')
}

/** Where the address book and the originals are: this browser, the server it is kept the same with, and the archives. */
export function ServerList() {
  const state = useSyncExternalStore(onState, serverState), known = useSyncExternalStore(onServers, knownServers)
  // in the app for the computer: the servers its own one is kept the same with
  const mine = useDesktop(), linked = linkedOf(mine), [joining, setJoining] = useState<Joining>()
  const [allowed, answer] = useAllowed()
  const [local, setLocal] = useState<LocalStorage>(), [used, setUsed] = useState<Used>(), [adding, setAdding] = useState<string>()
  useEffect(() => {
    let on = true
    void localStorageUse().then((x) => on && setLocal(x), () => {})
    void serverStorageUse().then((x) => on && setUsed(x?.used))
    return () => void (on = false)
  }, [])
  const measure = () => void localStorageUse().then(setLocal, () => {})
  /** How much the server on this computer may take. */
  const ownLimit = (id: string | undefined) => mine?.report?.config && !!id && id === mine.report.id && <LimitButton most={bytesOf(mine.report.config.maxStorage)} limits={BIG_LIMITS} onChange={(n) => void desktop!.setServer({ folder: mine.report!.folder, 'max-storage': Number.isFinite(n) ? String(n) : '' })} />
  const [told] = useAsked(() => json<ServerInfo[]>('/media/servers')), [all] = useAsked(() => json<Archived>('/media/archived'))
  const [there] = useAsked(() => json<There>('/device/sources'), 15_000, known)
  if (!state) return null
  const main = mainServer(), mainId = state.main ?? main.id, others = known.filter((s) => s.url !== main.url)
  const linkOf = (s: { url: string; id?: string }) => linked?.find((l) => isSame(l, s))
  /** Another server than the one on this computer, and not kept the same with it yet. */
  const apart = (s: { url: string; id?: string }) => !!linked && s.id !== mine?.report?.id && !linkOf(s)
  const mainAt = { url: main.url, id: mainId }
  const archives = (told ?? []).filter((s) => s.kind === 'archive' && s.id !== mainId)
  const rows: { id: string; info?: ServerInfo; at?: Known }[] = [
    ...archives.map((info) => ({ id: info.id, info, at: others.find((o) => o.id === info.id) })),
    ...others.filter((o) => !archives.some((s) => s.id === o.id)).map((at) => ({ id: at.id ?? at.url, at })),
    // those this window was never signed in to
    ...(linked ?? []).filter((l) => ![mainAt, ...others, ...archives.map((a) => ({ id: a.id, url: a.id }))].some((x) => isSame(l, x))).map(({ url, id, name, kind }) => ({ id: id ?? url, at: { url, id, name, kind } })),
  ]
  const syncButton = (address: string) =>
    adding === undefined && (
      <Button size="sm" onClick={() => setAdding(address)}>
        {tr('desktop.sync')}
      </Button>
    )
  const disconnect = (s: Known) => {
    // an archive the cloud knows is still in the list; another one is remembered for the next time
    if (archives.some((a) => a.id === s.id)) forgetServer(s.url)
    else remember(strip(s))
    void leave(s.url)
  }
  return (
    <>
      {state.temporary && <Notice className="mx-3 mb-4">{tr('syncOverview.temporary')}</Notice>}
      <Group title={tr('syncOverview.servers')}>
        <SyncRow on picture={<AppWindow className="size-5" />} title={tr('syncOverview.this-browser')} sub={lines(tr('syncOverview.this-browser-about'), versionLine(VERSION))} id={state.own}>
          {local && <StorageUse parts={local.parts} free={local.free} />}
          <LimitButton most={storageLimit()} limits={LIMITS} onChange={(n) => void setStorageLimit(n).then(measure)} />
        </SyncRow>
        {state.peers.map((p) => {
          const Icon = ICONS[p.kind]
          return (
            <SyncRow
              key={p.id}
              on={p.connected}
              picture={<Icon className="size-5" />}
              title={p.name}
              sub={lines(p.connected && !p.loaded ? tr('syncOverview.server-loading', { part: Math.round(p.part * 100) }) : !!p.lastSyncAt && tr('servers.last-there', { when: fmtTime(p.lastSyncAt) }), main.url || location.origin, versionLine(p.version), !!linkOf(mainAt) && !linkOf(mainAt)!.asked && tr('desktop.sync-on'), linkOf(mainAt)?.asked && tr('desktop.sync-asked'))}
              id={mainId}
              fault={misfit(p.version) ?? (p.rejected ? tr('transfer.password') : apart(mainAt) ? tr('desktop.sync-not') : undefined)}
              action={
                apart(mainAt)
                  ? syncButton(main.url || location.host)
                  : linkOf(mainAt) && (
                      <Button variant="ghost" size="icon" title={tr('servers.disconnect', { name: p.name })} onClick={() => setJoining({ stop: { ...main, ...mainAt, name: p.name }, main: !isLocal(mine!) })}>
                        <X />
                      </Button>
                    )
              }
            >
              {used && <UsedBy used={used} />}
              {ownLimit(mainId)}
            </SyncRow>
          )
        })}
        {rows.map(({ id, info, at }) => {
          const kind = info?.kind ?? at!.kind, name = info?.name ?? at!.name, Icon = ICONS[kind], now = at?.signedIn ? there?.[at.url] : undefined
          const link = linkOf({ id, url: at?.url ?? id }), wanted = apart({ id, url: at?.url ?? id })
          const all = [...(at ? [now?.url ?? at.url] : []), ...(info?.at ?? [])], addresses = all.filter((a, i) => all.findIndex((b) => hostOf(b) === hostOf(a)) === i)
          return (
            <SyncRow
              key={id}
              on={now ? !!now.there : (link?.connected ?? (!!link && !at?.signedIn))}
              picture={<Icon className="size-5" />}
              title={name}
              sub={lines(!!info?.seenAt && tr('servers.last-there', { when: fmtTime(info.seenAt) }), addresses.join('\n'), versionLine(now?.version), link && tr(link.asked ? 'desktop.sync-asked' : 'desktop.sync-on'), info?.frees && tr('servers.frees'))}
              id={info?.id ?? at?.id}
              fault={misfit(now?.version) ?? (now?.there === false ? tr('transfer.password') : wanted ? tr('desktop.sync-not') : undefined)}
              action={
                wanted ? (
                  syncButton(addresses[0] ?? '')
                ) : link && now?.there !== false ? (
                  <Button variant="ghost" size="icon" title={tr('servers.disconnect', { name })} onClick={() => setJoining({ stop: { name, kind, id, ...at, url: link.url } })}>
                    <X />
                  </Button>
                ) : at?.signedIn && now?.there !== false ? (
                  <Button variant="ghost" size="icon" title={tr('servers.disconnect', { name })} onClick={() => disconnect(at)}>
                    <X />
                  </Button>
                ) : (
                  adding === undefined && (
                    <Button variant="secondary" size="sm" onClick={() => setAdding(addresses[0] ?? '')}>
                      {tr('servers.connect')}
                    </Button>
                  )
                )
              }
            >
              {info?.used ? <UsedBy used={info.used} /> : at?.signedIn && <UsedAt url={at.url} />}
              {ownLimit(id)}
            </SyncRow>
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
              id={a.id}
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
        {!!all?.missing && !!archives.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('archive.n-missing', { n: number(all.missing), size: fmtBytes(all.missingBytes) })}</p>}
        {adding === undefined ? <AddRow label={tr('servers.add')} onClick={() => setAdding('')} /> : <ServerForm first={adding || (linked && !linked.length ? location.host : '')} onFound={(server, password) => (apart(server) ? setJoining({ server, password }) : remember(server))} onDone={() => setAdding(undefined)} />}
      </Group>
      {joining && <SyncDialog what={joining} onStopped={disconnect} onClose={() => setJoining(undefined)} />}
    </>
  )
}

/** `main`: the address book of this window is there, it will be the one on this computer. */
type Joining = { server: Known; password: string } | { stop: Known; main?: boolean }
/** Asks before the address book on this computer and that of a server become one, or go their own ways again. */
function SyncDialog({ what, onStopped, onClose }: { what: Joining; onStopped: (s: Known) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), stop = 'stop' in what ? what.stop : undefined, here = 'stop' in what && what.main
  const go = async () => {
    setBusy(true)
    const why = await ('server' in what ? syncWith(what.server, what.password) : here ? stopSync() : unlink(what.stop)).catch((err: Error) => err.message)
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
    <Group title={tr('servers.signed-in')}>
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
