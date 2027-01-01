import { dragEnd, dragKind, dragOver, hasFiles, isVCard, useDragOver } from './fileDrag'
import { askWhere } from './ScreenDrop'
import { locale, tr } from '@/i18n'
import { CircleCheck, Lightbulb, MessageSquareText, Star } from '@/components/icons'
import { dueText } from '@/model/tasks'
import { useKeptScroll, useUi } from '@/state/ui'
import { TaskCircle } from './tasks/parts'
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion, type PresenceState } from '@/hooks/useY'
import { orgSubInfo } from '@/model/orgTree'
import { filteredIds, filterActive } from '@/model/filter'
import { docStamp, VISIBLE_KEYS, displayName, getThing, isDeleted, kindOf, liveThings, personSubInfo, resolveWho, seedExample } from '@/model/ops'
import { docTitle } from '@/model/documents'
import { filePick } from '@/model/picks'
import { whenText } from '@/model/events'
import { PARTS, type Part } from '@/model/everything'
import { idsIn } from '@/model/facts'
import { hasPicture, type Media } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { partsText, placeTitle } from '@/model/places'
import { dayText } from '@/i18n/when'
import type { YThing } from '@/model/schema'
import { getRoots, KIND } from '@/model/schema'
import { useUsageLoaded } from '@/model/usage'
import { cn } from '@/lib/utils'
import { useDuplicateCount } from '@/model/inboxHere'
import { docSub, DocThumb } from './doc/DocThumb'
import { KindOptions, openDocument } from './doc/Documents'
import { DuplicatesRow } from './Duplicates'
import { DateTile } from './EventRow'
import { PART_NAMES, sortItems, useFiles, useParts, type Entry, type Item } from './everything'
import { FactSheet } from './facts/FactSheet'
import { Glass } from './glass/Glass'
import { LetterIndex } from './LetterIndex'
import { AppHeader, ListHeader } from './MainViewSwitch'
import { noCallout, PersonContextMenu } from './PersonActions'
import { PresenceDots } from './PresenceDots'
import { showPhoto } from './photo/open'
import { PlaceSign } from './PlaceSign'
import { useAllPicks } from './picks'
import { ThingAvatar } from './ThingAvatar'
import { TopFade } from './TopFade'

export const ListPanel = memo(function ListPanel({ presence }: { presence: PresenceState[] }) {
  const { doc, user, view, filter, selection, picked, compact, select } = useApp()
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
  // what is switched off in its options is left out, here and in the grid
  const out = useUi((u) => u.partsHidden)
  const items = useMemo(
    () => sortItems(doc, filteredIds(doc, filter, { trash }).filter((id) => !out.includes(kindOf(things.get(id)))).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) })), filter.sort, resolveWho(doc, user)),
    // the dates change with every edit, the names only with visible ones
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, byDate ? version : stamp, filter, trash, relevant && counted, out],
  )
  // everything else there is comes below the contacts, by what it is
  const parts = useParts(true, false), files = useFiles({ whole: true })
  const [fact, setFact] = useState('')
  const more = useMemo(() => {
    const pictures = files.list.filter((x) => !('mime' in x) || hasPicture(x as Media)).map((x) => x.id)
    const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
    const isOpen = (e: Entry) => (e.part === 'place' || e.part === 'event' || e.part === 'task' || e.part === 'topic') && selection.kind === e.part && selection.id === e.id
    const open = (e: Entry, m?: Media) => {
      if (e.part === 'place' || e.part === 'event' || e.part === 'task' || e.part === 'topic') return select({ kind: e.part, id: e.id })
      if (e.part === 'fact') return setFact(e.id)
      if (m) return hasPicture(m) ? showPhoto(m.id, { list: pictures }) : openDocument(m, query)
    }
    return PARTS.flatMap((part) => {
      const entries: Entry[] = part === 'file' ? files.list.map((x) => ({ part, id: x.id })) : part === 'person' || part === 'org' || out.includes(part) ? [] : (parts.get(part) ?? [])
      return entries.length ? [{ part, rows: entries.map((e) => ({ key: `${part}:${e.id}`, pick: FILES.has(part) ? filePick(e.id) : e.id, render: () => <EntryRow entry={e} open={isOpen(e)} onOpen={(m) => open(e, m)} /> })) }] : []
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, files.list, out, selection, filter.query, filter.tokens])
  const counts = useMemo(() => {
    const n = new Map<Part, number>(PARTS.map((p) => [p, parts.get(p)?.length ?? 0]))
    for (const id of filteredIds(doc, filter, { trash })) {
      const kind = kindOf(things.get(id)) as 'person' | 'org'
      n.set(kind, n.get(kind)! + 1)
    }
    return n
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, doc, stamp, filter, trash])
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
  const title = `${items.length.toLocaleString(locale)} ${trash ? tr('list.in-trash') : tr('list.contact', { n: items.length })}`
  const options = <KindOptions className="size-11" parts={counts} files={files.counts} />

  return (
    <div className="relative flex h-full flex-col bg-(--ground) pr-(--safe-r) pl-(--safe-l) text-sidebar-foreground [--ground:var(--sidebar)] [--head:calc(var(--safe-t)+4rem)]">
      {/* under the pinned letter */}
      <TopFade className="z-10 h-(--head)" />
      <div className="absolute inset-x-0 top-0 z-30 grid gap-2.5 pr-[calc(var(--safe-r)+0.75rem)] pl-[calc(var(--safe-l)+0.75rem)] pt-[calc(var(--safe-t)+0.5rem)] pb-3 lg:pt-[calc(var(--safe-t)+0.75rem)]">
        {compact ? <AppHeader /> : <ListHeader title={title} action={options} />}
      </div>

      <VirtualList
        items={items}
        mine={mine}
        more={more}
        top={[
          // desktop: it stands in the header
          compact && (
            <div key="title" className="flex h-[54px] items-center justify-between gap-2 pr-3 pl-4.5">
              <h2 className="min-w-0 truncate text-2xl font-bold tracking-tight tabular-nums">{title}</h2>
              {options}
            </div>
          ),
          doubles > 0 && <DuplicatesRow key="doubles" n={doubles} />,
        ].filter(Boolean)}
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
        {(hasAny || trash) && items.length === 0 && !more.length && <p className="p-4 text-sm text-muted-foreground">{trash ? tr('list.trash-empty') : tr('common.no-results-dot')}</p>}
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
      {fact && <FactSheet title={tr('common.fact')} ids={[fact]} onClose={() => setFact('')} />}
    </div>
  )
})

/**
 * One contact. Open: blue. Chosen (long press → Auswählen, or Cmd/Ctrl click): a blue check on the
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
      data-pick={id}
      data-pick-look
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
      onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey)}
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

const FILES = new Set<Part>(['recipe', 'note', 'file'])
const roundIcon = 'flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5'

/** Something that is no contact, in the same kind of row: a place, an event, a fact, a thing or a file. A file is handed to `onOpen`. */
function EntryRow({ entry: e, open, onOpen }: { entry: Entry; open: boolean; onOpen: (m?: Media) => void }) {
  const { doc } = useApp()
  const m = e.part === 'recipe' || e.part === 'note' || e.part === 'file' ? mediaOf(e.id) : undefined
  let icon: ReactNode = <span className={roundIcon} />, title = '', sub = ''
  if (e.part === 'place') [icon, title, sub] = [<PlaceSign id={e.place.id} size={38} />, placeTitle(e.place), e.place.name ? partsText(e.place.parts).replace(/\s*\n\s*/g, ', ') : '']
  else if (e.part === 'event') [icon, title, sub] = [<DateTile event={e.event} size={38} />, e.event.title || tr('common.event'), whenText(e.event)]
  else if (e.part === 'task') [icon, title, sub] = [<span className={cn(roundIcon, 'bg-transparent')}><TaskCircle done={!!e.task.done} className={open ? 'border-white text-white' : undefined} /></span>, e.task.title || tr('common.task'), dueText(e.task)]
  else if (e.part === 'topic') [icon, title, sub] = [<span className={roundIcon}><Lightbulb /></span>, e.topic.name, e.topic.facts ? tr('topics.n-facts', { n: e.topic.facts }) : '']
  else if (e.part === 'fact') [icon, title, sub] = [<span className={roundIcon}><MessageSquareText /></span>, e.fact.text, [[...new Set(idsIn(e.fact))].map((id) => displayName(getThing(doc, id))).filter(Boolean).slice(0, 2).join(', '), dayText(e.fact.at)].filter(Boolean).join(' · ')]
  else if (m) [icon, title, sub] = [<DocThumb m={m} className="size-[38px] shrink-0 rounded-md" />, docTitle(m), docSub(m)]
  return (
    <button data-pick={FILES.has(e.part) ? filePick(e.id) : e.id} className={cn('mx-1.5 flex h-[54px] w-[calc(100%-0.75rem)] items-center gap-3 rounded-lg px-2 text-left text-base', open ? 'bg-blue-600 text-white' : 'hover:bg-sidebar-accent')} onClick={() => onOpen(m)}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {sub && <span className={cn('block truncate text-xs', open ? 'text-white/80' : 'text-muted-foreground')}>{sub}</span>}
      </span>
    </button>
  )
}

const ROW_H = 54
const HEADER_H = 28
/** A letter, in the middle above the pictures. */
const letterMark = 'left-[19px] flex size-7 items-center justify-center text-xs font-semibold'
/** The name of what follows the contacts, at the same place. */
const partMark = 'left-3.5 flex h-7 w-fit items-center px-2.5 text-xs font-semibold tracking-wide whitespace-nowrap uppercase'
const OVERSCAN = 600 // px drawn above and below the visible part

/**
 * The A–Z list, drawing only the rows on screen (a few thousand contacts stay smooth).
 * Rows have a fixed height. The letter of the section at the top stops below the header, on glass, until the
 * next one takes its place. All letters stand at the right, to jump to them (LetterIndex).
 */
function VirtualList({ items, mine, more, top: first, sections, renderItem, footer }: { items: Item[]; mine?: Item; /** what comes below the contacts, each part under its name */ more: { part: Part; rows: { key: string; pick: string; render: () => ReactNode }[] }[]; /** rows above all */ top: React.ReactNode[]; sections: boolean; renderItem: (item: Item) => React.ReactNode; footer: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useKeptScroll(ref, 'listScroll')
  useAllPicks(ref, () => [...items.map((x) => x.id), ...more.flatMap((m) => m.rows.map((r) => r.pick))])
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
    const rows: ({ kind: 'header'; letter: string; top: number; wide?: boolean } | { kind: 'item'; item: Item; top: number } | { kind: 'other'; key: string; render: () => ReactNode; top: number })[] = []
    // `wide`: the name of a part, not a letter
    const headers: { letter: string; top: number; wide?: boolean }[] = []
    let top = first.length * ROW_H, prev = ''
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
    for (const { part, rows: entries } of more) {
      top += rows.length ? 12 : 0
      const head = { letter: PART_NAMES[part], top, wide: true }
      rows.push({ kind: 'header', ...head })
      headers.push(head)
      top += HEADER_H
      for (const { key, render } of entries) {
        rows.push({ kind: 'other', key, render, top })
        top += ROW_H
      }
    }
    return { rows, headers, letters: headers.filter((h) => !h.wide), height: top }
  }, [items, mine, more, sections, first.length])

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
  const jumps = layout.letters.length > 1 && layout.height > scroll.height
  const jump = (i: number) => {
    const el = ref.current!
    el.scrollTop = layout.letters[i].top
    setChosen({ i, top: el.scrollTop })
    setScroll({ top: el.scrollTop, height: el.clientHeight })
  }

  return (
    <>
      <div ref={ref} className={cn('relative min-h-0 flex-1 overflow-y-auto pt-(--head) pb-[calc(var(--safe-b)+5rem)]', jumps && '[scrollbar-width:none]')}>
        {pinned && (
          <div className="pointer-events-none sticky top-0 z-20 h-0">
            <div key={pinned.letter} className={cn(pinned.wide ? partMark : letterMark, 'glass-float relative isolate origin-top rounded-full', !held && '[&>.glass]:transition-opacity starting:[&>.glass]:opacity-0')} style={{ scale: size }}>
              <Glass />
              {pinned.letter}
            </div>
          </div>
        )}
        <div className={cn('relative', jumps && 'mr-4')} style={{ height: layout.height }}>
          {first.length > 0 && <div className={cn('absolute inset-x-0 top-0', jumps && '-right-4')}>{first}</div>}
          {visible.map((row) =>
            row.kind === 'header' ? (
              // from the top edge on, the one on glass stands for it
              !(pinned && row.top <= pinned.top) && (
                <div key={'h' + row.letter} className={cn(row.wide ? partMark : letterMark, 'absolute text-muted-foreground')} style={{ top: row.top }}>
                  {row.letter}
                </div>
              )
            ) : row.kind === 'other' ? (
              <div key={row.key} className="absolute inset-x-0" style={{ top: row.top, height: ROW_H }}>
                {row.render()}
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
      {jumps && (
        <LetterIndex
          className="absolute top-(--head) right-(--safe-r) bottom-[calc(var(--safe-b)+4.5rem)] z-20"
          letters={layout.letters.map((h) => h.letter)}
          active={chosen.top === scroll.top ? chosen.i : layout.letters.findLastIndex((h) => h.top <= scroll.top)}
          onPick={jump}
          onHeld={setHeld}
        />
      )}
    </>
  )
}
