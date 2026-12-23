import { Bookmark, Check, ChevronDown, MapPin, Plus, Settings2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { getThing, kindOf, resolveWho, val } from '@/model/ops'
import { createOrgCategory, entryPeriod, labelKey, orgCategories, partsText, passingLabels, placeTitle, toggleOwn, type AddressEntry, type OrgCategoryEntry, type PlaceInfo } from '@/model/places'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** An emoji as large as an avatar; a pin while there is none. */
export function EmojiTile({ emoji = '', size = 36, className }: { emoji?: string; size?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-muted leading-none text-muted-foreground', className)} style={{ width: size, height: size, fontSize: size * 0.52 }} aria-hidden>
      {emoji || <MapPin style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  )
}

/** In the sheet's list of steps: a category by its emoji, a place by a pin. */
export function SelectionEmoji({ id }: { id: string }) {
  const { doc } = useApp()
  return <EmojiTile emoji={val(getThing(doc, id), 'emoji')} size={24} />
}

const badge = 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap text-foreground'

/** Categories in a row, small and only to read; what is over comes last, faded. */
export function CategoryBadges({ categories, className }: { categories: OrgCategoryEntry[]; className?: string }) {
  if (!categories.length) return null
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {categories.map((c) => (
        <span key={c.propId} className={cn(badge, c.past && 'opacity-55')} title={entryPeriod(c) || undefined}>
          {c.emoji && <span>{c.emoji}</span>}
          {c.label}
        </span>
      ))}
    </span>
  )
}

/** A place in a list: its name and address. */
export function PlaceRow({ place }: { place: PlaceInfo }) {
  const { select } = useApp()
  const sub = place.name && partsText(place.parts)
  return (
    <button className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => select({ kind: 'place', id: place.id })}>
      <EmojiTile />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{placeTitle(place)}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
    </button>
  )
}

/** Menu to add a category: all of them, searchable, a new one from what is typed, and the way to edit them. */
export function CategoryPicker({ exclude, onPick, className, children }: { exclude: string[]; onPick: (id: string) => void; className?: string; children: ReactNode }) {
  const { doc, user, openPlaceCategories } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const all = orgCategories(doc)
  const shown = all.filter((c) => c.label && c.label.toLowerCase().includes(labelKey(q)))
  const isNew = q.trim() && !all.some((c) => labelKey(c.label) === labelKey(q))
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setQ('')
      }}
    >
      <DropdownMenuTrigger className={className}>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" align="center">
        {/* the menu would take the letters for its own search */}
        <div className="p-1" onKeyDown={(e) => !['Escape', 'ArrowDown', 'ArrowUp', 'Tab'].includes(e.key) && e.stopPropagation()}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kategorie suchen" aria-label="Kategorie suchen" className="h-9" />
        </div>
        {shown.map((c) => (
          <DropdownMenuItem key={c.id} disabled={exclude.includes(c.id)} onClick={() => onPick(c.id)}>
            <span className="w-5 text-center text-base leading-none">{c.emoji}</span>
            <span className="flex-1">{c.label}</span>
            {exclude.includes(c.id) && <Check />}
          </DropdownMenuItem>
        ))}
        {isNew && (
          <DropdownMenuItem onClick={() => onPick(createOrgCategory(doc, user, q))}>
            <Plus /> „{q.trim()}“ anlegen
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => openPlaceCategories()}>
          <Settings2 /> Kategorien verwalten…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Your own list: puts this place or organisation among your addresses ("Visited", "Mag ich", "Want
 * to go") or takes it out again. `here`: the addresses that mean it, anybody's.
 */
export function RememberMenu({ here, link }: { here: AddressEntry[]; link: () => Record<string, string> }) {
  const { doc, user } = useApp()
  const me = getThing(doc, resolveWho(doc, user))
  if (kindOf(me) !== KIND.person) return null
  const labels = passingLabels(doc)
  const mine = (key: string) => here.filter((e) => e.t === me && labelKey(String(e.prop.get('label') ?? '')) === key)
  const had = labels.filter((l) => mine(l.key).length)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="secondary" className="max-w-full rounded-full bg-background shadow-xs" />}>
        {had.length ? <span>{had.map((l) => l.emoji).join(' ')}</span> : <Bookmark />}
        <span className="truncate">{had.length ? had.map((l) => l.label).join(', ') : 'Merken'}</span>
        <ChevronDown className="opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="center">
        {labels.map((l) => (
          <DropdownMenuItem key={l.key} role="menuitemcheckbox" aria-checked={had.includes(l)} closeOnClick={false} onClick={() => toggleOwn(doc, user, me!, l.label, mine(l.key), link())}>
            <span className="w-5 text-center text-base leading-none">{l.emoji}</span>
            <span className="flex-1">{l.label}</span>
            {had.includes(l) && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
