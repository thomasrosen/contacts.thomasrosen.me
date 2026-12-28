import { locale, tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from '@/components/icons'
import { useApp, type Selection } from '@/context'
import { cn } from '@/lib/utils'
import { displayName, getThing, kindOf, resolveWho, whoName } from '@/model/ops'
import { loadSoon } from '@/model/mediaSoon'
import { KIND } from '@/model/schema'
import { changesOf, countView, useUsageVersion, viewsOf, type Counts } from '@/model/usage'
import { useSelection, useUi } from '@/state/ui'
import { fmtTime } from './Fields'
import { sourcesOf } from '@/model/sources'
import { Sources } from './Sources'
import { ThingAvatar } from './ThingAvatar'

const pairKey = (a: string, b: string) => [a, b].sort().join('|')

const total = (m: Counts) => [...m.values()].reduce((a, b) => a + b, 0)
const amount = (n: number, one: string, many: string) => `${n.toLocaleString(locale)} ${n === 1 ? one : many}`

type Stamps = { get: (key: string) => unknown }

/**
 * The end of every page: who added and changed it when, how often it was opened and changed; a
 * tap on a number shows by whom. `changes`: the things whose changes count (default: `id`).
 */
export function UsageFooter({ id, stamps, changes = [id], added = tr('usage.created'), className }: { id: string; stamps?: Stamps; changes?: string[]; added?: string; className?: string }) {
  const { doc } = useApp()
  useUsageVersion()
  const [open, setOpen] = useState<'views' | 'changes' | ''>('')
  const thing = getThing(doc, id), views = viewsOf(doc, id), changed: Counts = new Map()
  for (const c of changes) for (const [who, n] of changesOf(doc, c)) changed.set(who, (changed.get(who) ?? 0) + n)
  const list = open === 'views' ? views : open === 'changes' ? changed : null
  const button = (key: 'views' | 'changes', label: string) => (
    <button
      className={cn('rounded-full px-2.5 py-1 font-medium tabular-nums transition-colors', open === key ? 'bg-foreground/10 text-foreground' : 'hover:bg-foreground/5 hover:text-foreground')}
      aria-expanded={open === key}
      onClick={() => setOpen(open === key ? '' : key)}
    >
      {label}
    </button>
  )
  return (
    <div className={cn('px-6 text-center text-xs text-muted-foreground', className)}>
      {stamps && (
        <p>
          {trx('usage.stamps', { added, stamps: fmtTime(stamps.get('createdAt')), stamps2: whoName(doc, stamps.get('createdBy')), x: <br />, stamps3: fmtTime(stamps.get('updatedAt')), stamps4: whoName(doc, stamps.get('updatedBy')) })}
        </p>
      )}
      <div className="mt-1.5 flex justify-center gap-1">
        {button('views', amount(total(views), tr('usage.view'), tr('usage.views')))}
        {button('changes', amount(total(changed), tr('usage.change'), tr('usage.changes')))}
      </div>
      <CopyId id={changes.length === 1 ? changes[0] : id} />
      {list && list.size > 0 && <Who counts={list} />}
      {/* people and organisations have theirs on their fields, connections in their cards */}
      {([KIND.event, KIND.place] as string[]).includes(kindOf(thing)) || (sourcesOf(thing).length > 0 && ![KIND.person, KIND.org].includes(kindOf(thing) as 'person')) ? <Sources of={thing} className="mt-2 justify-center" /> : null}
    </div>
  )
}

/** What this is called in texts, `@{ID}`: to be marked, or copied with the small button. */
function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  // two at once have none of their own
  if (!id || id.includes('|')) return null
  return (
    <p className="mt-1 flex items-center justify-center text-2xs text-muted-foreground/70">
      <span className="truncate font-mono select-all">{id}</span>
      <button
        className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-foreground/5 hover:text-foreground [&_svg]:size-3.5"
        title={tr('usage.copy-id')}
        aria-label={tr('usage.copy-id')}
        onClick={async () => {
          await navigator.clipboard.writeText(id)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? <Check /> : <Copy />}
      </button>
    </p>
  )
}

function Who({ counts }: { counts: Counts }) {
  const { doc } = useApp()
  const rows = [...counts].sort((a, b) => b[1] - a[1]), most = rows[0][1]
  return (
    <div className="mx-auto mt-2 grid max-w-80 animate-in gap-1.5 text-left text-sm text-foreground duration-200 fade-in-0 slide-in-from-top-1">
      {rows.map(([id, n]) => {
        const t = getThing(doc, id)
        return (
          <div key={id} className="flex items-center gap-2.5">
            <ThingAvatar thing={t} size={26} mark={false} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate">{t ? displayName(t) : whoName(doc, id)}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">{n.toLocaleString(locale)}</span>
              </span>
              <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-foreground/10">
                <span className="block h-full rounded-full bg-[#0a84ff]" style={{ width: `${(n / most) * 100}%` }} />
              </span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** What of the sheet is counted as looked at. */
function subject(s: Selection): string {
  if (s.kind === 'things') return s.ids.length === 1 ? s.ids[0] : ''
  if (s.kind === 'pair') return pairKey(s.a, s.b)
  return s.kind === 'event' || s.kind === 'place' || s.kind === 'orgCategory' ? s.id : ''
}
export const pairId = pairKey

/** shorter is only paging past it */
const LOOKED_AT = 1000

/** Counts whatever is opened. What is still open after a reload does not count again. `shown`: the page that is there, also when nobody opened it (one's own card). */
export function CountViews({ shown }: { shown: Selection | null }) {
  const { doc, user } = useApp()
  const me = resolveWho(doc, user)
  // what is only edited in the panel is looked at on its page
  const page = subject(useUi((u) => u.page) ?? { kind: 'none' }), panel = subject(useSelection())
  useCounted(page, me)
  useCounted(panel === page ? '' : panel, me)
  const photo = useUi((u) => u.openPhoto)
  useCounted(photo, me)
  useSoon(photo || panel || page || subject(shown ?? { kind: 'none' }))
  return null
}
/** The pictures that probably come next are loaded, also after a reload. */
function useSoon(id: string) {
  const { doc } = useApp()
  useEffect(() => {
    if (!id) return
    const t = setTimeout(() => void loadSoon(doc, id.split('|')), LOOKED_AT)
    return () => clearTimeout(t)
  }, [doc, id])
}
function useCounted(id: string, me: string) {
  const last = useRef(id)
  useEffect(() => {
    if (last.current === id) return
    if (!id) return void (last.current = '')
    const t = setTimeout(() => {
      last.current = id
      countView(id, me)
    }, LOOKED_AT)
    return () => clearTimeout(t)
  }, [id, me])
}
