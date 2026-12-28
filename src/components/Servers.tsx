import { useEffect, useState, useSyncExternalStore } from 'react'
import { ask, onServer } from '@/browser/page'
import { Check, ChevronDown, Database, HardDrive, Plus, TriangleAlert, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { number, tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { addressOf, checkServer, forgetServer, HOME, knownServers, mainServer, onServers, remember, sourceOf, type Known } from '@/model/servers'
import type { Archived, ServerInfo, Used } from '@/server/homes'
import { fmtTime } from './Fields'
import { AddRow, Group } from './Grouped'
import { ListRow, RowText } from './ListRow'
import { StorageUse } from './StorageBar'

const useKnown = () => useSyncExternalStore(onServers, knownServers)
const hostOf = (url: string) => (url || location.origin).replace(/^https?:\/\//, '')
const iconOf = (s: Pick<Known, 'kind'>) => (s.kind === 'archive' ? HardDrive : Database)

/** `url` undefined: what is typed is no address (yet). */
export type Choice = Pick<Known, 'name' | 'kind'> & { url?: string }

/** Where to sign in: the one the app comes from, one that was used before, or another address. */
export function ServerChoice({ value, onChange }: { value: Choice; onChange: (s: Choice) => void }) {
  const known = useKnown(), [open, setOpen] = useState(false), [address, setAddress] = useState<string>()
  const pick = (s: Known) => {
    onChange(s)
    setAddress(undefined)
    setOpen(false)
  }
  return (
    <div className="grid gap-1">
      <Label>{tr('servers.server')}</Label>
      <div className="divide-y overflow-hidden rounded-lg border">
        {!open ? (
          <ListRow onClick={() => setOpen(true)} aria-expanded={false}>
            <RowText title={value.name} sub={hostOf(value.url ?? '')} />
            <ChevronDown className="size-4 text-muted-foreground" />
          </ListRow>
        ) : (
          <>
            {[HOME, ...known].map((s) => (
              <div key={s.url} className="flex items-center">
                <ListRow onClick={() => pick(s)}>
                  <RowText title={s.name} sub={hostOf(s.url)} />
                  {address === undefined && s.url === value.url && <Check className="size-4" />}
                </ListRow>
                {s.url && (
                  <button type="button" className="flex size-10 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground" title={tr('servers.forget', { name: s.name })} onClick={() => (forgetServer(s.url), s.url === value.url && onChange(HOME))}>
                    <X className="size-4" />
                  </button>
                )}
              </div>
            ))}
            {address === undefined ? (
              <ListRow onClick={() => (setAddress(''), onChange({ name: '', kind: 'archive' }))}>
                <Plus className="size-4" />
                <RowText title={tr('servers.other')} />
              </ListRow>
            ) : (
              <Address bare value={address} onChange={(a) => (setAddress(a), onChange({ name: a, kind: 'archive', url: addressOf(a) }))} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

const Address = ({ value, bare, onChange }: { value: string; /** in a list that has a border itself */ bare?: boolean; onChange: (v: string) => void }) => (
  <Input autoFocus inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={tr('servers.address')} placeholder="localhost:4748" className={cn('h-10 text-base', bare && 'rounded-none border-0 shadow-none focus-visible:ring-0')} value={value} onChange={(e) => onChange(e.target.value)} />
)

/** What the servers said about originals: which archives there are, and what none of them has. */
function useArchives() {
  const [told, setTold] = useState<{ servers: ServerInfo[]; all: Archived }>()
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined
    const look = async () => {
      timer = undefined
      const [servers, all] = await Promise.all(['/media/servers', '/media/archived'].map((path) => ask(path)))
      if (alive && servers.ok && all.ok) setTold({ servers: ((await servers.json()) as ServerInfo[]).filter((s) => s.kind === 'archive'), all: (await all.json()) as Archived })
    }
    void look()
    const end = onServer('state', () => void (timer ??= setTimeout(() => void look(), 2000)))
    return () => {
      alive = false
      clearTimeout(timer)
      end()
    }
  }, [])
  return told
}

/** What takes how much space on a server. */
export const UsedBy = ({ used: { free, ...parts } }: { used: Used }) => <StorageUse parts={parts} free={free} />

/** The disks that keep the originals, and what is not on any of them yet. */
export function Archives() {
  const known = useKnown(), told = useArchives(), [adding, setAdding] = useState<string>()
  const main = mainServer().url, others = known.filter((s) => s.url !== main), all = told?.all
  const rows = [
    ...(told?.servers ?? []).map((s) => ({ id: s.id, name: s.name, kind: s.kind, seenAt: s.seenAt, frees: s.frees, used: s.used, at: others.find((o) => o.id === s.id) })),
    ...others.filter((o) => !told?.servers.some((s) => s.id === o.id)).map((o) => ({ id: o.url, name: o.name, kind: o.kind, seenAt: 0, frees: false, used: undefined, at: o })),
  ]
  return (
    <Group title={tr('servers.originals')}>
      {rows.map(({ id, name, kind, seenAt, frees, used, at }) => {
        const Icon = iconOf({ kind })
        return (
          <div key={id} className="flex items-start gap-3 px-3 py-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Icon className="size-5" />
            </span>
            <RowText title={name} sub={[seenAt && tr('servers.last-there', { when: fmtTime(seenAt) }), at?.key !== undefined && hostOf(at.url)].filter(Boolean).join(' · ')}>
              {frees && <span className="block text-xs text-muted-foreground">{tr('servers.frees')}</span>}
              {used && <UsedBy used={used} />}
            </RowText>
            {at?.key !== undefined ? (
              <Button variant="ghost" size="icon" title={tr('servers.disconnect', { name })} onClick={() => forgetServer(at.url)}>
                <X />
              </Button>
            ) : (
              adding === undefined && (
                <Button variant="secondary" size="sm" onClick={() => setAdding(at ? hostOf(at.url) : '')}>
                  {tr('servers.connect')}
                </Button>
              )
            )}
          </div>
        )
      })}
      {!!all?.missing && !!told?.servers.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('archive.n-missing', { n: number(all.missing), size: fmtBytes(all.missingBytes) })}</p>}
      {adding === undefined ? <AddRow label={tr('servers.add')} onClick={() => setAdding('')} /> : <ServerForm first={adding} onDone={() => setAdding(undefined)} />}
    </Group>
  )
}

/** Address and password of a server that is asked for originals. */
export function ServerForm({ first, onDone }: { first: string; onDone: () => void }) {
  const [address, setAddress] = useState(first), [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const url = addressOf(address)
    if (!url) return setError(tr('servers.address-wrong'))
    setBusy(true)
    const found = await checkServer(url, key)
    setBusy(false)
    if (found === 'wrong') return setError(tr('app.password-wrong'))
    if (found === 'offline') return setError(tr('servers.unreachable'))
    remember({ ...found, key })
    onDone()
  }
  return (
    <form onSubmit={submit} className="grid gap-2 px-3 py-2.5">
      <Address value={address} onChange={(a) => (setAddress(a), setError(''))} />
      <Input type="password" autoComplete="off" aria-label={tr('common.password')} placeholder={tr('common.password')} className="h-10 text-base" value={key} onChange={(e) => (setKey(e.target.value), setError(''))} />
      {error && (
        <p className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="mt-px size-3.5 shrink-0" /> {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {tr('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {tr('servers.connect')}
        </Button>
      </div>
    </form>
  )
}

let names: Promise<Map<string, string>> | undefined
/** What the archives are called, by their id. */
function useNames(need: boolean) {
  const [now, setNow] = useState<Map<string, string>>()
  useEffect(() => {
    if (!need) return
    let alive = true
    names ??= ask('/media/servers').then(async (r) => new Map(r.ok ? ((await r.json()) as ServerInfo[]).map((s) => [s.id, s.name]) : []))
    void names.then((n) => {
      if (!n.size) names = undefined
      if (alive) setNow(n)
    })
    return () => void (alive = false)
  }, [need])
  return now
}

/** On which disks the original is, and whether the cloud has it too. Nothing as long as there is no archive. */
export function WhereIs({ m }: { m: Media }) {
  const names = useNames(!!(m.homes?.length || m.away))
  useKnown()
  if (!names || !(m.homes?.length || m.away)) return null
  const at = (m.homes ?? []).map((id) => names.get(id) ?? id).join(', ')
  const text = !m.away ? tr('servers.original-both', { name: at }) : !at ? tr('servers.original-lost') : sourceOf(m) ? tr('servers.original-on', { name: at }) : tr('servers.original-only', { name: at })
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-muted-foreground">
      <HardDrive className="mt-px size-4 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
    </p>
  )
}
