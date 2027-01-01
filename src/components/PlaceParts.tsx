import { tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { Check, MapPin, Plus, Settings2, X } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import type { MapQuery } from '@/model/mapLinks'
import { categoryMark } from '@/model/mark'
import { getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { hasParts } from '@/model/address'
import { createOrgCategory, entryPeriod, formatGeo, labelKey, labelsFor, orgCategories, parseGeo, setLabelUses, partsText, placeTitle, type LabelFor, type OrgCategoryEntry, type PlaceInfo } from '@/model/places'
import { cn } from '@/lib/utils'
import { fieldBox } from './Grouped'
import { MapMenu } from './MapLinks'
import { noCallout } from './PersonActions'
import { Mark } from './Mark'
import { PlaceSign } from './PlaceSign'
import { Input } from './ui/input'
import { MenuHelp } from './Help'

/** What a category is shown with (Mark.tsx), as large as an avatar; a pin while there is none. A place itself: PlaceSign. */
export function MarkTile({ mark = '', size = 36, className }: { mark?: string; size?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-muted leading-none text-muted-foreground', className)} style={{ width: size, height: size, fontSize: size * 0.52 }} aria-hidden>
      {mark ? <Mark mark={mark} className="text-foreground" /> : <MapPin style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  )
}

/** In the sheet's list of steps: a category by its mark, a place by its sign. */
export function SelectionMark({ id }: { id: string }) {
  const { doc } = useApp()
  const t = getThing(doc, id)
  return kindOf(t) === KIND.place ? <PlaceSign id={id} size={24} /> : <MarkTile mark={categoryMark(id, t)} size={24} />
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

/** A place in a list: its name and address, with the symbol of what it is. Or a place nothing is kept about: what it is called, how to open it, and where it is in other maps (`query`). */
export function PlaceRow({ place, title = place ? placeTitle(place) : '', sub = place?.name ? partsText(place.parts) : '', query = null, onOpen }: { place?: PlaceInfo; title?: string; sub?: string; query?: MapQuery | null; onOpen?: () => void }) {
  const { select } = useApp()
  return (
    // one that is kept can be chosen, and has the maps in the menu for that
    <MapMenu query={place ? null : query} render={<ListRow data-pick={place?.id} className={noCallout} onClick={onOpen ?? (() => place && select({ kind: 'place', id: place.id }))} />}>
      <PlaceSign id={place?.id} />
      <RowText title={title} sub={sub} />
    </MapMenu>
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
        <MenuHelp id="labels" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The exact spot of a place or an address: "50.73743, 7.09820" typed or pasted from another map; saved when the field is left. */
export function GeoRow({ place, onGeo, always }: { place: Pick<PlaceInfo, 'parts' | 'geo'> & { name?: string }; onGeo: (geo: string) => void; /** it can be taken away even when nothing else says where it is */ always?: boolean }) {
  const saved = place.geo ? formatGeo(place.geo).replace(',', ', ') : ''
  const [text, setText] = useState(saved)
  const [known, setKnown] = useState(saved)
  if (known !== saved) {
    setKnown(saved)
    setText(saved)
  }
  const bad = !!text.trim() && !parseGeo(text)
  const save = () => {
    const geo = parseGeo(text)
    if (geo) onGeo(formatGeo(geo))
    else setText(saved)
  }
  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-sm text-muted-foreground">{tr('common.location')}</span>
        <input
          className={cn(fieldBox, 'h-8 min-w-0 flex-1 px-2 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring/40')}
          aria-label={tr('placePage.coordinates')}
          placeholder={hasParts(place.parts) ? tr('placePage.from-address') : '50.73743, 7.09820'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {place.geo && (always || hasParts(place.parts)) && (
          <button className="shrink-0 text-muted-foreground hover:text-foreground" title={tr('placePage.use-address')} aria-label={tr('placePage.use-address')} onClick={() => onGeo('')}>
            <X className="size-4" />
          </button>
        )}
      </div>
      {bad && <p className="mt-1 text-xs text-destructive">{tr('placePage.coordinates-example')}</p>}
    </div>
  )
}
