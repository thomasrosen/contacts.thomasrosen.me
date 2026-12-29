import { tr } from '@/i18n'
import { ArrowDown, ArrowUp, ArrowUpDown } from '@/components/icons'
import type { ReactNode } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { birthYear } from '@/model/kinship'
import { orgSubInfo } from '@/model/orgTree'
import { categoryOf, displayName, getThing, kindOf } from '@/model/ops'
import { KIND, type Direction } from '@/model/schema'
import { LinkMark } from './Mark'
import { noCallout, PersonContextMenu } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'

/* What the cleanup dialogs (relatives, organisations) share: two entries and how they are connected. */

/** A person (with birth year) or an organisation (with its legal form); opens on click. */
export function CleanupEntry({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const t = getThing(doc, id)
  const y = birthYear(doc, id)
  const sub = kindOf(t) === KIND.org ? orgSubInfo(doc, id, t) : y && `*${y}`
  return (
    <PersonContextMenu ids={[id]} render={<button className={cn('flex min-w-0 items-center gap-2.5 text-left', noCallout)} onClick={() => clickThing(id, false)} title={tr('common.open')} />}>
      <ThingAvatar thing={t} size={32} />
      <span className="min-w-0">
        <span className="block text-sm font-medium break-words">{displayName(t)}</span>
        {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
      </span>
    </PersonContextMenu>
  )
}

/** ↓ from the upper to the lower person, ↑ the other way, ↕ undirected (or both ways). */
export type Way = 'down' | 'up' | 'both'
export const wayOf = (l: { dir: Direction }, top: string, from: string): Way => (l.dir === 'both' ? 'both' : (l.dir === 'ab') === (from === top) ? 'down' : 'up')
const WayIcon = ({ way, className }: { way: Way; className?: string }) => {
  const I = way === 'down' ? ArrowDown : way === 'up' ? ArrowUp : ArrowUpDown
  return <I className={cn('size-3.5 shrink-0', className)} />
}

/** A category as a small badge with its colour and which way it points. */
export function CategoryBadge({ id, way, className }: { id: string; way: Way; className?: string }) {
  const { doc } = useApp()
  const c = categoryOf(doc, id)
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs', className)}>
      <WayIcon way={c.directed ? way : 'both'} />
      <LinkMark c={c} className={c.icon ? undefined : 'size-2'} />
      <span className="truncate">{c.label}</span>
    </span>
  )
}

/** Upper person, how they are connected now (badge), lower person: like the contact list, for two. */
export function Pair({ top, bottom, middle }: { top: string; bottom: string; middle: ReactNode }) {
  return (
    <div className="grid gap-1">
      <CleanupEntry id={top} />
      <div className="flex min-w-0 items-center gap-2 pl-[15px]">
        <span className="h-6 w-px shrink-0 bg-border" />
        <span className="min-w-0 pl-2">{middle}</span>
      </div>
      <CleanupEntry id={bottom} />
    </div>
  )
}

export const cleanupTile = 'grid gap-3 rounded-2xl bg-background p-3 shadow-xs ring-1 ring-black/5 dark:ring-white/10'
