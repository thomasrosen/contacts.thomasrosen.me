import { Check, MapPin, Plus, Settings2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { getThing, kindOf, val } from '@/model/ops'
import { createPlaceCategory, entryPeriod, labelKey, placeAddress, placeCategories, placeEmoji, placeInfo, type PlaceCategoryEntry, type PlaceInfo } from '@/model/places'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { Input } from './ui/input'

/** An emoji as large as an avatar; a pin while there is none. */
export function EmojiTile({ emoji, size = 36, className }: { emoji: string; size?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-muted leading-none text-muted-foreground', className)} style={{ width: size, height: size, fontSize: size * 0.52 }} aria-hidden>
      {emoji || <MapPin style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  )
}

/** In the sheet's list of steps: a place or a category by its emoji. */
export function SelectionEmoji({ id }: { id: string }) {
  const { doc } = useApp()
  const t = getThing(doc, id)
  return <EmojiTile emoji={!t ? '' : kindOf(t) === KIND.place ? placeEmoji(placeInfo(doc, id, t)) : val(t, 'emoji')} size={24} />
}

const badge = 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap'

/** The categories of a place in a row, small and only to read; what it no longer is comes last, faded. */
export function CategoryBadges({ categories, className }: { categories: PlaceCategoryEntry[]; className?: string }) {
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

/** A place in a list: emoji, name, address, categories. */
export function PlaceRow({ place, line, badges = true }: { place: PlaceInfo; /** instead of the address */ line?: string; badges?: boolean }) {
  const { select, selection } = useApp()
  const open = selection.kind === 'place' && selection.id === place.id
  const sub = line ?? placeAddress(place)
  return (
    <button className={cn('flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-muted/50', open && 'bg-primary/5')} onClick={() => select({ kind: 'place', id: place.id })}>
      <EmojiTile emoji={placeEmoji(place)} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{place.name}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
        {badges && <CategoryBadges categories={place.categories} className="mt-1" />}
      </span>
    </button>
  )
}

/** Menu to add a category: all of them, searchable, a new one from what is typed, and the way to edit them. */
export function CategoryPicker({ exclude, onPick, className, children }: { exclude: string[]; onPick: (id: string) => void; className?: string; children: ReactNode }) {
  const { doc, user, openPlaceCategories } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const all = placeCategories(doc, 'place')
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
          <DropdownMenuItem onClick={() => onPick(createPlaceCategory(doc, user, 'place', q))}>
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
