import { tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { Check, MapPin, Plus, Settings2 } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { categoryMark } from '@/model/mark'
import { getThing } from '@/model/ops'
import { createOrgCategory, entryPeriod, labelKey, labelsFor, orgCategories, setLabelUses, partsText, placeTitle, type LabelFor, type OrgCategoryEntry, type PlaceInfo } from '@/model/places'
import { cn } from '@/lib/utils'
import { Mark } from './Mark'
import { Input } from './ui/input'

/** What a category is shown with (Mark.tsx), as large as an avatar; a pin while there is none. */
export function MarkTile({ mark = '', size = 36, className }: { mark?: string; size?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-muted leading-none text-muted-foreground', className)} style={{ width: size, height: size, fontSize: size * 0.52 }} aria-hidden>
      {mark ? <Mark mark={mark} className="text-foreground" /> : <MapPin style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  )
}

/** In the sheet's list of steps: a category by its mark, a place by a pin. */
export function SelectionMark({ id }: { id: string }) {
  const { doc } = useApp()
  return <MarkTile mark={categoryMark(id, getThing(doc, id))} size={24} />
}

const badge = 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs whitespace-nowrap text-foreground'

/** Categories in a row, small and only to read; what is over comes last, faded. */
export function CategoryBadges({ categories, className }: { categories: OrgCategoryEntry[]; className?: string }) {
  if (!categories.length) return null
  return (
    <span className={cn('flex flex-wrap gap-1', className)}>
      {categories.map((c) => (
        <span key={c.propId} className={cn(badge, c.past && 'opacity-55')} title={entryPeriod(c) || undefined}>
          {c.mark && <Mark mark={c.mark} />}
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
    <ListRow onClick={() => select({ kind: 'place', id: place.id })}>
      <MarkTile />
      <RowText title={placeTitle(place)} sub={sub} />
    </ListRow>
  )
}

/** Menu to add a label: all there are for such a thing (`use`), searchable, a new one from what is typed, and the way to edit them. */
export function CategoryPicker({ use, exclude, onPick, className, children }: { use: LabelFor; exclude: string[]; onPick: (id: string) => void; className?: string; children: ReactNode }) {
  const { doc, user, openCategories } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const all = labelsFor(doc, use)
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
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('placeParts.label-search')} aria-label={tr('placeParts.label-search')} className="h-9" />
        </div>
        {shown.map((c) => (
          <MenuItem key={c.id} disabled={exclude.includes(c.id)} onClick={() => onPick(c.id)}>
            <Mark mark={c.mark} className="w-5 text-center text-base leading-none" />
            <span className="flex-1">{c.label}</span>
            {exclude.includes(c.id) && <Check />}
          </MenuItem>
        ))}
        {isNew && (
          <MenuItem
            onClick={() => {
              // it may be there for something else
              const there = orgCategories(doc).find((c) => labelKey(c.label) === labelKey(q))
              if (there) setLabelUses(doc, user, there.id, [...there.uses, use])
              onPick(there?.id ?? createOrgCategory(doc, user, q, '', [use]))
            }}
          >
            <Plus /> {tr('placeParts.create-named', { q: q.trim() })}
          </MenuItem>
        )}
        <MenuSeparator />
        <MenuItem onClick={() => openCategories(use)}>
          <Settings2 /> {tr('placeParts.labels-manage')}
        </MenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
