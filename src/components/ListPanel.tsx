import { dragEnd, dragKind, dragOver, hasFiles, isVCard, useDragOver } from './fileDrag'
import { askWhere } from './ScreenDrop'
import { locale, tr } from '@/i18n'
import { CircleCheck, Star } from '@/components/icons'
import { useKeptScroll } from '@/state/ui'
import type * as Y from 'yjs'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion, type PresenceState } from '@/hooks/useY'
import { orgSubInfo } from '@/model/orgTree'
import { filteredIds, filterActive, type Sort } from '@/model/filter'
import { collator, docStamp, VISIBLE_KEYS, displayName, isDeleted, kindOf, liveThings, personSubInfo, resolveWho, seedExample, val } from '@/model/ops'
import type { YThing } from '@/model/schema'
import { getRoots, KIND } from '@/model/schema'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { cn } from '@/lib/utils'
import { useDuplicateCount } from '@/model/inboxHere'
import { DuplicatesRow } from './Duplicates'
import { Glass } from './glass/Glass'
import { LetterIndex } from './LetterIndex'
import { AppHeader, ListHeader } from './MainViewSwitch'
import { noCallout, PersonContextMenu } from './PersonActions'
import { PresenceDots } from './PresenceDots'
import { ListSearch } from './Search'
import { SortButton } from './SortButton'
import { ThingAvatar } from './ThingAvatar'
import { TopFade } from './TopFade'
import { SORTS } from './viewChoices'

/** first letter for the A–Z sections (accents folded, other characters under #) */
const initialOf = (name: string) => {
  const c = name.replace(/^@/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

export type Item = { id: string; t: YThing; name: string; letter?: string; mine?: boolean }

/** By what one has most to do with; by name: A–Z with a letter per section; by date: newest first, without sections. */
export function sortItems(doc: Y.Doc, items: Item[], sort: Sort, me: string): Item[] {
  if (sort === 'relevant') return byRelevance(items, (it) => relevance(doc, it.id, me), (it) => it.name)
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
  const { doc, user, view, filter, setFilter, selection, picked, compact, side } = useApp()
  // changes show up a moment later, never in the way of typing
  const version = useDocVersion(doc, { throttleMs: 150 })
  // the rows only change when something they show changed (not e.g. a typed note)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamp = useMemo(() => docStamp(doc, { links: true, keys: [...VISIBLE_KEYS, 'date'] }) ?? 'v' + version, [doc, version])
  const { things, core } = getRoots(doc)
  const selected = selection.kind === 'things' ? selection.ids : []
  const trash = view === 'trash'

  // what one looks at here moves up only the next time: the list never jumps under the pointer
  const counted = useUsageLoaded()
  const relevant = filter.sort === 'relevant'
  const byDate = filter.sort === 'updated' || filter.sort === 'created'
  const items = useMemo(
    () => sortItems(doc, filteredIds(doc, filter, { trash }).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) })), filter.sort, resolveWho(doc, user)),
    // the dates change with every edit, the names only with visible ones
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, byDate ? version : stamp, filter, trash, relevant && counted],
  )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hasAny = useMemo(() => liveThings(doc).some(([, t]) => [KIND.person, KIND.org].includes(kindOf(t) as 'person')), [doc, stamp])
  // like Apple Contacts: your own card first, whatever the sort (not while searching, filtering or in the trash)
  const myId = resolveWho(doc, user)
  const myThing = myId ? things.get(myId) : undefined
  const mine = useMemo<Item | undefined>(
    () => (!trash && !filter.query.trim() && !filterActive(filter) && myThing && !isDeleted(myThing) ? { id: myId, t: myThing, name: displayName(myThing), mine: true } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myId, myThing, stamp, filter, trash],
  )

  const doubles = useDuplicateCount(!!mine)

  return (
    <div className="relative flex h-full flex-col bg-(--ground) pr-(--safe-r) pl-(--safe-l) text-sidebar-foreground [--ground:var(--sidebar)] [--head:calc(var(--safe-t)+4rem)]">
      {/* under the pinned letter */}
      <TopFade className="z-10 h-(--head)" />
      <div className="absolute inset-x-0 top-0 z-30 grid gap-2.5 pr-[calc(var(--safe-r)+0.75rem)] pl-[calc(var(--safe-l)+0.75rem)] pt-[calc(var(--safe-t)+0.5rem)] pb-3">
        {compact ? <AppHeader /> : <ListHeader title={`${items.length.toLocaleString(locale)} ${trash ? tr('list.in-trash') : tr('list.contact', { n: items.length })}`} action={items.length > 1 && <SortButton labels={SORTS} value={{ by: filter.sort }} onChange={({ by }) => setFilter({ ...filter, sort: by })} />} />}
      </div>

      <VirtualList
        items={items}
        mine={mine}
        top={doubles > 0 && <DuplicatesRow n={doubles} />}
        sections={!byDate && !relevant}
        footer={
          <>
        {!trash && !hasAny && (
          <div className="grid gap-2 p-4 text-sm text-muted-foreground">
            {tr('common.contacts-empty')}
            <Button variant="secondary" size="sm" onClick={() => seedExample(doc, user)}>
              {tr('list.create-examples')}
            </Button>
          </div>
        )}
        {(hasAny || trash) && items.length === 0 && <p className="p-4 text-sm text-muted-foreground">{trash ? tr('list.trash-empty') : tr('common.no-results-dot')}</p>}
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
      {side === 'list' && <TopFade from="bottom" className="z-10 h-14" />}
      {side === 'list' && <ListSearch />}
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
  const sub = mine ? tr('list.my-card') : org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t)
  // files held over the row are theirs; with Alt, and contacts to import, they are for the window as a whole (ScreenDrop)
  const zone = `list-${id}`, over = useDragOver(zone)
  const takes = (e: React.DragEvent) => hasFiles(e.dataTransfer) && !e.altKey
  const onFiles = (e: React.DragEvent) => {
    if (!takes(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, dragKind(e.dataTransfer))
  }
  const onDrop = (e: React.DragEvent) => {
    if (!takes(e) || [...e.dataTransfer.files].some(isVCard)) return
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    askWhere([...e.dataTransfer.files], [id])
  }
  return (
    <PersonContextMenu
      ids={[id]}
      render={
    <button
      className={cn(
        'mx-1.5 flex h-[54px] w-[calc(100%-0.75rem)] items-center gap-3 rounded-lg px-2 text-left text-base',
        noCallout,
        open ? 'bg-blue-600 text-white' : picked ? 'bg-blue-600/10 hover:bg-blue-600/15' : 'hover:bg-sidebar-accent',
        over && over !== 'vcard' && 'outline-2 -outline-offset-2 outline-primary outline-dashed',
        over && over !== 'vcard' && !open && 'bg-primary/10',
      )}
      onDragEnter={onFiles}
      onDragOver={onFiles}
      onDrop={onDrop}
      aria-pressed={picked}
      onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey || e.shiftKey)}
    />
      }
    >
      <span className="relative shrink-0">
        <ThingAvatar thing={t} size={38} className={cn(open && picked && 'outline-white!')} />
        {picked && (
          <CircleCheck filled className={cn('absolute -right-1 -bottom-1 size-[18px] rounded-full bg-white text-blue-600 ring-2', open ? 'ring-blue-600' : 'ring-sidebar')} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 font-medium">
          <span className="truncate">{name}</span>
          {core && <Star filled className={cn('size-3 shrink-0', open ? 'text-white' : 'text-amber-400')} />}
        </span>
        {sub && <span className={cn('block truncate text-xs', open ? 'text-white/80' : 'text-muted-foreground')}>{sub}</span>}
      </span>
      <PresenceDots who={presence} />
    </PersonContextMenu>
  )
}

const ROW_H = 54
const HEADER_H = 28
/** A letter, in the middle above the pictures. */
const letterMark = 'left-[19px] flex size-7 items-center justify-center text-xs font-semibold'
const OVERSCAN = 600 // px drawn above and below the visible part

/**
 * The A–Z list, drawing only the rows on screen (a few thousand contacts stay smooth).
 * Rows have a fixed height. The letter of the section at the top stops below the header, on glass, until the
 * next one takes its place. All letters stand at the right, to jump to them (LetterIndex).
 */
function VirtualList({ items, mine, top: first, sections, renderItem, footer }: { items: Item[]; mine?: Item; /** one row above all */ top?: React.ReactNode; sections: boolean; renderItem: (item: Item) => React.ReactNode; footer: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useKeptScroll(ref, 'listScroll')
  const [scroll, setScroll] = useState({ top: 0, height: 800 })
  const [held, setHeld] = useState(false)
  // the last letters can't reach the top: the one that was picked counts until one scrolls on
  const [chosen, setChosen] = useState({ i: -1, top: -1 })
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
    let top = first ? ROW_H : 0, prev = ''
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
  }, [items, mine, sections, !!first])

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
  // the last section that started above the top edge
  const at = layout.headers.findLastIndex((h) => h.top <= scroll.top)
  const pinned = scroll.top > 0 ? layout.headers[at] : undefined
  // it shrinks as the next one comes, so the two never overlap
  const next = layout.headers[at + 1]
  const size = next ? Math.min(1, (next.top - scroll.top) / HEADER_H) : 1
  const jumps = layout.headers.length > 1 && layout.height > scroll.height
  const jump = (i: number) => {
    const el = ref.current!
    el.scrollTop = layout.headers[i].top
    setChosen({ i, top: el.scrollTop })
    setScroll({ top: el.scrollTop, height: el.clientHeight })
  }

  return (
    <>
      <div ref={ref} className={cn('relative min-h-0 flex-1 overflow-y-auto pt-(--head) pb-[calc(var(--safe-b)+5rem)]', jumps && '[scrollbar-width:none]')}>
        {pinned && (
          <div className="pointer-events-none sticky top-0 z-20 h-0">
            <div key={pinned.letter} className={cn(letterMark, 'glass-float relative isolate origin-top rounded-full', !held && '[&>.glass]:transition-opacity starting:[&>.glass]:opacity-0')} style={{ scale: size }}>
              <Glass />
              {pinned.letter}
            </div>
          </div>
        )}
        <div className={cn('relative', jumps && 'mr-4')} style={{ height: layout.height }}>
          {first && <div className="absolute inset-x-0 top-0">{first}</div>}
          {visible.map((row) =>
            row.kind === 'header' ? (
              // from the top edge on, the one on glass stands for it
              !(pinned && row.top <= pinned.top) && (
                <div key={'h' + row.letter} className={cn(letterMark, 'absolute text-muted-foreground')} style={{ top: row.top }}>
                  {row.letter}
                </div>
              )
            ) : (
              <div key={(row.item.mine ? 'mine:' : '') + row.item.id} className="absolute inset-x-0" style={{ top: row.top, height: ROW_H }}>
                {renderItem(row.item)}
              </div>
            ),
          )}
        </div>
        {footer}
      </div>
      {jumps && (
        <LetterIndex
          className="absolute top-(--head) right-(--safe-r) bottom-[calc(var(--safe-b)+4.5rem)] z-20"
          letters={layout.headers.map((h) => h.letter)}
          active={chosen.top === scroll.top ? chosen.i : at}
          onPick={jump}
          onHeld={setHeld}
        />
      )}
    </>
  )
}
