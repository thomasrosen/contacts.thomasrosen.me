import { CircleCheck, CircleX, ListFilter, Search, Star, Trash2, X } from 'lucide-react'
import { useKeptScroll } from '@/state/ui'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { useDocVersion, type PresenceState } from '@/hooks/useY'
import { orgSubInfo } from '@/model/orgTree'
import { EMPTY_FILTER, filteredIds, filterActive, type Sort } from '@/model/filter'
import { categoryOf, collator, docStamp, VISIBLE_KEYS, displayName, isDeleted, kindOf, liveCategories, liveThings, personSubInfo, resolveWho, seedExample, val } from '@/model/ops'
import type { YThing } from '@/model/schema'
import { getRoots, KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { AppHeader, roundButton } from './MainViewSwitch'
import { noCallout, PersonContextMenu } from './PersonActions'
import { PresenceDots } from './PresenceDots'
import { ThingAvatar } from './ThingAvatar'

/** first letter for the A–Z sections (accents folded, other characters under #) */
const initialOf = (name: string) => {
  const c = name.replace(/^@/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

const SORTS: { key: Sort; title: string }[] = [
  { key: 'name', title: 'Vorname' },
  { key: 'familyName', title: 'Nachname' },
  { key: 'updated', title: 'Zuletzt geändert' },
  { key: 'created', title: 'Zuletzt hinzugefügt' },
]

type Item = { id: string; t: YThing; name: string; letter?: string; mine?: boolean }

/** By name: A–Z with a letter per section; by date: newest first, without sections. */
function sortItems(items: Item[], sort: Sort): Item[] {
  if (sort === 'updated' || sort === 'created') {
    const at = (t: YThing) => ((sort === 'updated' ? t.get('updatedAt') : t.get('createdAt')) as number | undefined) ?? 0
    return items.sort((a, b) => at(b.t) - at(a.t) || collator.compare(a.name, b.name))
  }
  if (sort === 'familyName') {
    // people by last name (then first name), organisations by their name
    const keyed = items.map((it) => {
      const family = kindOf(it.t) === KIND.person ? val(it.t, 'familyName') : ''
      return { it, key: family ? `${family} ${it.name}` : it.name }
    })
    keyed.sort((a, b) => collator.compare(a.key, b.key))
    return keyed.map(({ it, key }) => ({ ...it, letter: initialOf(key) }))
  }
  return items.sort((a, b) => collator.compare(a.name, b.name)).map((it) => ({ ...it, letter: initialOf(it.name) }))
}

export const ListPanel = memo(function ListPanel({ presence }: { presence: PresenceState[] }) {
  const { doc, user, view, setView, filter, setFilter, selection, picked } = useApp()
  // changes show up a moment later, never in the way of typing
  const version = useDocVersion(doc, { throttleMs: 150 })
  // the rows only change when something they show changed (not e.g. a typed note)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamp = useMemo(() => docStamp(doc, { links: true, keys: [...VISIBLE_KEYS, 'date'] }) ?? 'v' + version, [doc, version])
  const { things, core } = getRoots(doc)
  const [message, setMessage] = useState('')
  const selected = selection.kind === 'things' ? selection.ids : []
  const trash = view === 'trash'

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(t)
  }, [message])

  const byDate = filter.sort === 'updated' || filter.sort === 'created'
  const items = useMemo(
    () => sortItems(filteredIds(doc, filter, { trash }).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) })), filter.sort),
    // the dates change with every edit, the names only with visible ones
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, byDate ? version : stamp, filter, trash],
  )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hasAny = useMemo(() => liveThings(doc).some(([, t]) => [KIND.person, KIND.org].includes(kindOf(t) as 'person')), [doc, stamp])
  const narrowed = filterActive(filter) || trash || filter.sort !== 'name'
  // like Apple Contacts: your own card first, whatever the sort (not while searching, filtering or in the trash)
  const myId = resolveWho(doc, user)
  const myThing = myId ? things.get(myId) : undefined
  const mine = useMemo<Item | undefined>(
    () => (!trash && !filter.query.trim() && !filterActive(filter) && myThing && !isDeleted(myThing) ? { id: myId, t: myThing, name: displayName(myThing), mine: true } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myId, myThing, stamp, filter, trash],
  )
  const cats = liveCategories(doc)

  return (
    <div className="relative flex h-full flex-col bg-sidebar pr-(--safe-r) pl-(--safe-l) text-sidebar-foreground">
      <div className="grid gap-2.5 border-b px-3 pt-[calc(var(--safe-t)+0.5rem)] pb-3">
        <AppHeader presence={presence} count={items.length} onMessage={setMessage} />
        <div className="flex gap-2">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-black/5 dark:bg-white/10 px-3.5 focus-within:ring-3 focus-within:ring-ring/50">
            <Search className="size-[18px] shrink-0 text-muted-foreground" />
            <input
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              placeholder={trash ? 'Im Papierkorb suchen' : 'Suchen'}
              value={filter.query}
              onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            />
            {filter.query && (
              <button className="-mr-1 flex size-6 items-center justify-center rounded-full text-muted-foreground" title="Suche leeren" onClick={() => setFilter({ ...filter, query: '' })}>
                <CircleX className="size-[18px] fill-muted-foreground/40 text-sidebar" />
              </button>
            )}
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(roundButton, 'size-10', narrowed ? 'bg-primary text-primary-foreground hover:bg-primary/80' : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15')}
              title="Filtern und sortieren"
            >
              <ListFilter className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Sortieren nach</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={filter.sort} onValueChange={(v) => setFilter({ ...filter, sort: v as Sort })}>
                  {SORTS.map((o) => (
                    <DropdownMenuRadioItem key={o.key} value={o.key} closeOnClick={false}>
                      {o.title}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Anzeigen</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={filter.coreOnly} closeOnClick={false} onCheckedChange={(v) => setFilter({ ...filter, coreOnly: v })}>
                  <Star /> Nur Kernmitglieder
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem checked={trash} closeOnClick={false} onCheckedChange={(v) => setView(v ? 'trash' : 'all')}>
                  <Trash2 /> Papierkorb
                </DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Nach Verbindung</DropdownMenuLabel>
                {cats.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={filter.categories.includes(c.id)}
                    closeOnClick={false}
                    onCheckedChange={(v) => setFilter({ ...filter, categories: v ? [...filter.categories, c.id] : filter.categories.filter((x) => x !== c.id) })}
                  >
                    <Dot color={c.color} />
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              {filterActive(filter) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setFilter({ ...EMPTY_FILTER, query: filter.query, showOrgs: filter.showOrgs, sort: filter.sort })}>
                    <X /> Filter zurücksetzen
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {(filterActive(filter) || trash) && (
          <div className="flex flex-wrap gap-1">
            {trash && (
              <Chip onRemove={() => setView('all')}>
                <Trash2 className="size-3" /> Papierkorb
              </Chip>
            )}
            {filter.coreOnly && <Chip onRemove={() => setFilter({ ...filter, coreOnly: false })}>Kernmitglieder</Chip>}
            {filter.categories.map((id) => {
              const c = categoryOf(doc, id)
              return (
                <Chip key={id} onRemove={() => setFilter({ ...filter, categories: filter.categories.filter((x) => x !== id) })}>
                  <Dot color={c.color} className="size-2" /> {c.label}
                </Chip>
              )
            })}
          </div>
        )}
        {message && <p className="text-xs text-muted-foreground">{message}</p>}
      </div>

      <VirtualList
        items={items}
        mine={mine}
        sections={!byDate}
        footer={
          <>
        {!trash && !hasAny && (
          <div className="grid gap-2 p-4 text-sm text-muted-foreground">
            Noch keine Kontakte.
            <Button variant="secondary" size="sm" onClick={() => seedExample(doc, user)}>
              Beispieldaten anlegen
            </Button>
          </div>
        )}
        {(hasAny || trash) && items.length === 0 && <p className="p-4 text-sm text-muted-foreground">{trash ? 'Der Papierkorb ist leer.' : 'Keine Treffer.'}</p>}
          </>
        }
        renderItem={({ id, t, name, mine }) => (
          <Row
            id={id}
            t={t}
            name={name}
            mine={mine}
            core={core.has(id)}
            open={selected.includes(id)}
            picked={picked.includes(id)}
            presence={presence.filter((s) => s.focus === id)}
          />
        )}
      />
    </div>
  )
})

/**
 * One contact. Open: blue. Chosen (long press → Auswählen, or Cmd/Shift click): a blue check on the
 * picture and a light blue row. Right click or holding it opens its context menu.
 */
function Row({ id, t, name, mine, core, open, picked, presence }: { id: string; t: YThing; name: string; mine?: boolean; core: boolean; open: boolean; picked: boolean; presence: PresenceState[] }) {
  const { doc, clickThing } = useApp()
  const org = kindOf(t) === KIND.org
  const sub = mine ? 'Meine Karte' : org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t)
  return (
    <PersonContextMenu
      ids={[id]}
      render={
    <button
      className={cn(
        'mx-1.5 flex h-[54px] w-[calc(100%-0.75rem)] items-center gap-3 rounded-lg px-2 text-left text-[15px]',
        noCallout,
        open ? 'bg-blue-600 text-white' : picked ? 'bg-blue-600/10 hover:bg-blue-600/15' : 'hover:bg-sidebar-accent',
      )}
      aria-pressed={picked}
      onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey || e.shiftKey)}
    />
      }
    >
      <span className="relative shrink-0">
        <ThingAvatar thing={t} size={38} className={cn(open && picked && 'outline-white!')} />
        {picked && (
          <CircleCheck className={cn('absolute -right-1 -bottom-1 size-[18px] rounded-full fill-blue-600 text-white ring-2', open ? 'ring-blue-600' : 'ring-sidebar')} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 font-medium">
          <span className="truncate">{name}</span>
          {core && <Star className={cn('size-3 shrink-0', open ? 'fill-white text-white' : 'fill-amber-400 text-amber-400')} />}
        </span>
        {sub && <span className={cn('block truncate text-xs', open ? 'text-white/80' : 'text-muted-foreground')}>{sub}</span>}
      </span>
      <PresenceDots who={presence} />
    </PersonContextMenu>
  )
}

const ROW_H = 54
const HEADER_H = 28
const OVERSCAN = 600 // px drawn above and below the visible part

/**
 * The A–Z list, drawing only the rows on screen (a few thousand contacts stay smooth).
 * Rows have a fixed height; the letter of the section at the top stays pinned like a sticky header.
 */
function VirtualList({ items, mine, sections, renderItem, footer }: { items: Item[]; mine?: Item; sections: boolean; renderItem: (item: Item) => React.ReactNode; footer: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useKeptScroll(ref, 'listScroll')
  const [scroll, setScroll] = useState({ top: 0, height: 800 })
  useLayoutEffect(() => {
    const el = ref.current!
    let frame = 0
    const read = () => {
      frame = 0
      setScroll((s) => (s.top === el.scrollTop && s.height === el.clientHeight ? s : { top: el.scrollTop, height: el.clientHeight }))
    }
    const onScroll = () => void (frame ||= requestAnimationFrame(read))
    read()
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(onScroll)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  // flat rows (section headers + entries) with their offsets
  const layout = useMemo(() => {
    const rows: ({ kind: 'header'; letter: string; top: number } | { kind: 'item'; item: Item; top: number })[] = []
    const headers: { letter: string; top: number }[] = []
    let top = 0, prev = ''
    // your own card on top, above the first letter (it also stays at its place in the list)
    if (mine) {
      rows.push({ kind: 'item', item: mine, top })
      top += ROW_H
    }
    for (const item of items) {
      const letter = item.letter ?? ''
      if (sections && letter !== prev) {
        rows.push({ kind: 'header', letter, top })
        headers.push({ letter, top })
        top += HEADER_H
        prev = letter
      }
      rows.push({ kind: 'item', item, top })
      top += ROW_H
    }
    return { rows, headers, height: top }
  }, [items, mine, sections])

  // binary search for the first row that reaches into the drawn area
  const from = scroll.top - OVERSCAN, to = scroll.top + scroll.height + OVERSCAN
  let lo = 0, hi = layout.rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (layout.rows[mid].top + ROW_H < from) lo = mid + 1
    else hi = mid
  }
  const visible = []
  for (let i = lo; i < layout.rows.length && layout.rows[i].top < to; i++) visible.push(layout.rows[i])
  // pinned letter: the last section that started above the top edge
  let pinned: { letter: string; top: number } | undefined
  for (const h of layout.headers) {
    if (h.top <= scroll.top) pinned = h
    else break
  }
  const next = pinned && layout.headers[layout.headers.indexOf(pinned) + 1]
  const push = next ? Math.min(0, next.top - scroll.top - HEADER_H) : 0 // the next letter pushes it out

  return (
    <div ref={ref} className="relative min-h-0 flex-1 overflow-y-auto pb-[calc(var(--safe-b)+0.5rem)] max-lg:pb-[calc(var(--safe-b)+5rem)]">
      {pinned && scroll.top > 0 && (
        <div className="pointer-events-none sticky top-0 z-20 h-0">
          <div className="flex h-7 items-center bg-sidebar/95 px-4 text-xs font-semibold text-muted-foreground backdrop-blur" style={{ transform: `translateY(${push}px)` }}>
            {pinned.letter}
          </div>
        </div>
      )}
      <div className="relative" style={{ height: layout.height }}>
        {visible.map((row) =>
          row.kind === 'header' ? (
            <div key={'h' + row.letter} className="absolute inset-x-0 flex h-7 items-center bg-sidebar/95 px-4 text-xs font-semibold text-muted-foreground" style={{ top: row.top }}>
              {row.letter}
            </div>
          ) : (
            <div key={(row.item.mine ? 'mine:' : '') + row.item.id} className="absolute inset-x-0" style={{ top: row.top, height: ROW_H }}>
              {renderItem(row.item)}
            </div>
          ),
        )}
      </div>
      {footer}
    </div>
  )
}

function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <button className="inline-flex items-center gap-1 rounded-full bg-sidebar-accent px-2 py-0.5 text-xs" onClick={onRemove}>
      {children}
      <X className="size-3 opacity-60" />
    </button>
  )
}
