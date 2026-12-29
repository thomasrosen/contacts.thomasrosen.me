import { useEffect, useState, useSyncExternalStore } from 'react'
import { ask, onServer, serverState } from '@/browser/page'
import { AppWindow, Database, HardDrive, Loader, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { number, tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { desktop, isLocal, stopSync, syncWith, useDesktop } from '@/model/desktop'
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
import { BIG_LIMITS, ENTER_ERRORS, hostOf, LimitButton, ServerForm, UsedAt, UsedBy } from './Servers'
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
const idLine = (id: string | undefined) => id && tr('servers.id', { id })

/** Where the address book and the originals are: this browser, the server it is kept the same with, and the archives. */
export function ServerList() {
  const state = useSyncExternalStore(onState, serverState), known = useSyncExternalStore(onServers, knownServers)
  // in the app for the computer: its own server, and whether that one is only for itself
  const mine = useDesktop(), alone = !!mine && isLocal(mine), [joining, setJoining] = useState<{ server: Known; password: string } | 'stop'>()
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
  const archives = (told ?? []).filter((s) => s.kind === 'archive' && s.id !== mainId)
  const rows: { id: string; info?: ServerInfo; at?: Known }[] = [
    ...archives.map((info) => ({ id: info.id, info, at: others.find((o) => o.id === info.id) })),
    ...others.filter((o) => !archives.some((s) => s.id === o.id)).map((at) => ({ id: at.id ?? at.url, at })),
  ]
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
        <SyncRow on picture={<AppWindow className="size-5" />} title={tr('syncOverview.this-browser')} sub={lines(tr('syncOverview.this-browser-about'), versionLine(VERSION), idLine(state.own))}>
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
              sub={lines(p.connected && !p.loaded ? tr('syncOverview.server-loading', { part: Math.round(p.part * 100) }) : !!p.lastSyncAt && tr('servers.last-there', { when: fmtTime(p.lastSyncAt) }), main.url || location.origin, versionLine(p.version), idLine(mainId))}
              fault={misfit(p.version) ?? (p.rejected ? tr('transfer.password') : undefined)}
              action={
                mine?.settings.server && !alone && (
                  <Button variant="ghost" size="icon" title={tr('servers.disconnect', { name: p.name })} onClick={() => setJoining('stop')}>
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
          const apart = alone && kind === 'relay'
          const all = [...(at ? [now?.url ?? at.url] : []), ...(info?.at ?? [])], addresses = all.filter((a, i) => all.findIndex((b) => hostOf(b) === hostOf(a)) === i)
          return (
            <SyncRow
              key={id}
              on={!!now?.there}
              picture={<Icon className="size-5" />}
              title={name}
              sub={lines(!!info?.seenAt && tr('servers.last-there', { when: fmtTime(info.seenAt) }), addresses.join('\n'), versionLine(now?.version), idLine(info?.id ?? at?.id), info?.frees && tr('servers.frees'))}
              fault={misfit(now?.version) ?? (now?.there === false ? tr('transfer.password') : apart ? tr('desktop.sync-not') : undefined)}
              action={
                apart && adding === undefined ? (
                  <Button size="sm" onClick={() => setAdding(addresses[0] ?? '')}>
                    {tr('desktop.sync')}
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
        {!!all?.missing && !!archives.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('archive.n-missing', { n: number(all.missing), size: fmtBytes(all.missingBytes) })}</p>}
        {adding === undefined ? <AddRow label={tr('servers.add')} onClick={() => setAdding('')} /> : <ServerForm first={adding || (alone ? location.host : '')} onFound={(server, password) => (alone && server.kind === 'relay' ? setJoining({ server, password }) : remember(server))} onDone={() => setAdding(undefined)} />}
      </Group>
      {joining && <SyncDialog what={joining} onClose={() => setJoining(undefined)} />}
    </>
  )
}

/** Asks before the address book on this computer becomes that of a server, or only its own again. */
function SyncDialog({ what, onClose }: { what: { server: Known; password: string } | 'stop'; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const go = async () => {
    setBusy(true)
    const why = await (what === 'stop' ? stopSync() : syncWith(what.server, what.password, (e) => tr(ENTER_ERRORS[e]))).catch((err: Error) => err.message)
    setBusy(false)
    setError(why)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{what === 'stop' ? tr('desktop.switch-here-title') : tr('desktop.sync-title', { name: what.server.name })}</DialogTitle>
          <DialogDescription>{what === 'stop' ? tr('desktop.switch-here-about') : tr('desktop.sync-about')}</DialogDescription>
        </DialogHeader>
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {tr('common.cancel')}
          </Button>
          <Button disabled={busy} onClick={() => void go()}>
            {busy && <Loader className="animate-spin" />}
            {what === 'stop' ? tr('desktop.switch') : tr('desktop.sync')}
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
