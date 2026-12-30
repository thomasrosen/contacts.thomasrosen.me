import { useEffect, useState, useSyncExternalStore } from 'react'
import { ask } from '@/browser/page'
import { Check, ChevronDown, Copy, HardDrive, Loader, Plus, TriangleAlert, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { cn } from '@/lib/utils'
import { enter, lastMail, usedAt, type Login } from '@/model/door'
import type { Media } from '@/model/media'
import { addressOf, forgetServer, HOME, knownServers, mainHas, mainServer, onServers, sourceOf, type Known } from '@/model/servers'
import type { ServerInfo, Used } from '@/server/homes'
import { ChoiceRow } from './calendar/setting-row'
import { ListRow, RowText } from './ListRow'
import { StorageUse } from './StorageBar'

const useKnown = () => useSyncExternalStore(onServers, knownServers)
export const hostOf = (url: string) => (url || location.origin).replace(/^https?:\/\//, '')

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

/** What takes how much space on a server. */
export const UsedBy = ({ used: { free, most: _, ...parts } }: { used: Used }) => <StorageUse parts={parts} free={free} />

const GB = 1e9
/** As much as a disk may have. */
export const BIG_LIMITS = [5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10_000, 20_000].map((n) => n * GB)
/** How much it may take at all. `most` undefined or Infinity: no limit. */
export function LimitRow({ most = Infinity, limits, set }: { most?: number; limits: number[]; set: (bytes: number) => void }) {
  const all = [...new Set([...limits, ...(Number.isFinite(most) ? [most] : [])])].filter(Number.isFinite).sort((a, b) => a - b)
  return <ChoiceRow label={tr('storage.limit-set')} value={String(most)} options={[Infinity, ...all].map((n) => ({ value: String(n), label: n === Infinity ? tr('storage.limit-none') : fmtBytes(n) }))} onChange={(v) => set(Number(v))} />
}

/** Where it can be reached: a click copies one. */
export function Addresses({ list }: { list: string[] }) {
  const [copied, setCopied] = useState('')
  return (
    <span className="grid min-w-0 justify-items-end gap-1.5">
      {list.map((a) => (
        <button key={a} type="button" title={tr('common.copy')} className="flex max-w-full items-center gap-1.5 text-muted-foreground hover:text-foreground" onClick={() => void navigator.clipboard.writeText(a).then(() => setCopied(a))}>
          <span className="truncate">{a}</span>
          {copied === a ? <Check className="size-4 shrink-0" /> : <Copy className="size-4 shrink-0" />}
        </button>
      ))}
    </span>
  )
}

/** Why signing in did not work. */
const ENTER_ERRORS = { wrong: 'app.password-wrong', offline: 'servers.unreachable', often: 'app.password-often', old: 'servers.outdated', newer: 'servers.newer' } as const
/** In words. Without an e-mail address a password hardly opens anything any more. */
export const enterError = (why: keyof typeof ENTER_ERRORS, mail: string) => tr(why === 'wrong' && !mail.trim() ? 'app.mail-missing' : ENTER_ERRORS[why])

/** The same, asked from there. */
export function UsedAt({ url }: { url: string }) {
  const [used, setUsed] = useState<Used>()
  useEffect(() => {
    let on = true
    void usedAt(url).then((u) => on && setUsed(u), () => {})
    return () => void (on = false)
  }, [url])
  return used ? <UsedBy used={used} /> : null
}

/** Signs in at a typed address. What is wrong comes back in words. `setup`: nobody is signed in anywhere yet. */
export async function enterAt(address: string, { mail, password }: Login, setup = false): Promise<Known | string> {
  const url = addressOf(address)
  if (!url) return tr('servers.address-wrong')
  // where the app comes from goes without its address only as long as that is the one signed in to: the session
  // has to lie under the same address as the server in the list
  const found = await enter(hostOf(url) === location.host && (setup || !mainServer().url) ? '' : url, password, mail)
  return typeof found === 'string' ? enterError(found, mail) : found
}

/**
 * The account at a server, tried at once. What is wrong stays to be corrected. `address`: what stands in the field
 * for it; without one it is known already. `go` gives '' when it is connected, which is then said for a moment;
 * why not, in words; or nothing, when something else goes on from there.
 */
export function LoginForm({ address: first, name, label, go, onDone }: { address?: string; /** of the server, if it is known */ name?: string; /** on the button */ label: string; go: (login: Login, address: string) => Promise<string | void>; onDone: () => void }) {
  const [address, setAddress] = useState(first ?? ''), [mail, setMail] = useState(lastMail), [password, setPassword] = useState(''), [error, setError] = useState(''), [is, setIs] = useState<'asking' | 'busy' | 'done'>('asking')
  const known = first === undefined, busy = is === 'busy'
  useEffect(() => {
    if (is !== 'done') return
    const timer = setTimeout(onDone, 8000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [is])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIs('busy')
    setError('')
    const why = await go({ mail: mail.trim(), password }, address).catch((err: Error) => err.message || tr('servers.unreachable'))
    if (why === undefined) return onDone()
    setIs(why ? 'asking' : 'done')
    setError(why)
  }
  if (is === 'done')
    return (
      <p role="status" className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-green-700 dark:text-green-400">
        <Check className="size-5 shrink-0" /> {name ? tr('archive.cloud-connected', { name }) : tr('servers.on')}
      </p>
    )
  return (
    <form onSubmit={submit} className="grid gap-2 px-3 py-2.5">
      {!known && <Address value={address} onChange={(a) => (setAddress(a), setError(''))} />}
      <Input type="email" autoComplete="off" autoCapitalize="none" autoFocus={known && !mail} disabled={busy} aria-label={tr('common.email')} placeholder={tr('common.email')} className="h-10 text-base" value={mail} onChange={(e) => (setMail(e.target.value), setError(''))} />
      <Input type="password" autoComplete="off" autoFocus={known && !!mail} disabled={busy} aria-label={tr('common.password')} placeholder={tr('common.password')} className="h-10 text-base" value={password} onChange={(e) => (setPassword(e.target.value), setError(''))} />
      {error && (
        <p role="alert" className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="mt-px size-3.5 shrink-0" /> {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {tr('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader className="animate-spin" />}
          {busy ? tr('servers.connecting') : label}
        </Button>
      </div>
    </form>
  )
}

/** Another server while everything is set up: it is only put on the list. */
export function ServerForm({ first, onDone, onFound }: { first: string; onFound: (s: Known, login: Login) => void; onDone: () => void }) {
  const go = async (login: Login, address: string) => {
    const found = await enterAt(address, login, true)
    if (typeof found === 'string') return found
    onFound(found, login)
  }
  return <LoginForm address={first} label={tr('servers.save-connect')} go={go} onDone={onDone} />
}

let names: Promise<Map<string, string>> | undefined
/** What the archives are called, by their id. */
export function useNames(need: boolean) {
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
  const main = mainServer()
  const at = (m.homes ?? []).map((id) => names.get(id) ?? (id === main.id ? main.name : id)).join(', ')
  const text = !m.away ? tr('servers.original-both', { name: at }) : !at ? tr('servers.original-lost') : mainHas(m) || sourceOf(m) ? tr('servers.original-on', { name: at }) : tr('servers.original-only', { name: at })
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-muted-foreground">
      <HardDrive className="mt-px size-4 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
    </p>
  )
}
