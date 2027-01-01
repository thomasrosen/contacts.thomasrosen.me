import { useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { lettersOf, marksOf, type Mark } from '@/lib/letterIndex'
import { givenTitle } from '@/model/documents'
import { metresText } from '@/model/area'
import { startsAt } from '@/model/events'
import { PARTS, type Part } from '@/model/everything'
import { factScore } from '@/model/factOrder'
import { useGeoVersion } from '@/model/geoCache'
import type { LngLat } from '@/model/geoData'
import { filePick } from '@/model/picks'
import { circleAround, dueAt, inOrder, monthAt, monthOfEvent, monthOfFile, monthsInOrder, monthTitle, placesInOrder, spread, type GridSort, type Keys } from '@/model/gridOrder'
import { pictureIn } from '@/model/filter'
import { SHOWN_PARTS, type GridLook } from '@/model/gridViews'
import { matters } from '@/model/matters'
import { DOC_KINDS, sortTime, type DocKind, type Media } from '@/model/media'
import type { More } from '@/model/mediaFar'
import { COLOR_LABELS, labelsOn, PLAIN_LABELS } from '@/model/mediaLabels'
import { useMore, useSpots, type Shown } from '@/model/mediaMany'
import { hasAll, mediaOf } from '@/model/mediaStore'
import { collator, resolveWho, val } from '@/model/ops'
import { heap, pileKind, pileOf, type Heap, type Pile } from '@/model/piles'
import { categoriesOf, orgCategories, placeTitle } from '@/model/places'
import type { YThing } from '@/model/schema'
import { usePile } from '@/model/stacked'
import { useUsageLoaded } from '@/model/usage'
import { whereabouts } from '@/model/whereabouts'
import { PART_NAMES, type Entry } from '../everything'
import { usePileNames } from '../photo/Stacks'

/* What stands in the grid, from top to bottom: its headings with their tiles, grouped and sorted as its view options say. */

/** An entry with what a file needs besides: what is known of it, and the stack it lies on top of. */
export type Tile = Entry & { m?: Shown; heap?: Heap<Tile>; /** one's own card, which also stands on top of all */ mine?: true }
/** `title`: '' where nothing is grouped. */
export type GridPart = { key: string; title: string; /** how many there are, each of a stack too */ n: number; tiles: Tile[]; /** what it is sorted by, above the first tile of each: letters, months or kinds */ marks?: Mark[] }
/** A recipe, a note or any other file. */
export const isFile = (x: Entry) => x.part === 'recipe' || x.part === 'note' || x.part === 'file'
/** What is chosen with it: of a stack everything on it. */
export const picksOf = (x: Tile): string[] => (x.heap?.list ?? [x]).map((e) => (isFile(e) ? filePick(e.id) : e.id))
/** The same before it is sorted. */
type Section = { key: string; title: string; n: number; tiles: Tile[] }

/** What has no date of its own. */
const UNDATED: Part[] = ['person', 'org', 'place', 'topic']
const NO_STACKS = new Map<string, string[]>()
const fileTile = (m: Shown): Tile => ({ part: 'file', id: m.id, m })
/** Those that lie on a stack as one. */
function onStacks(list: Tile[], items: (string | Pile)[] | undefined, keep = false): Tile[] {
  if (!items || !list.length) return list
  const { list: shown, heaps } = heap(list, items, NO_STACKS, keep)
  return shown.map((x) => (heaps.has(x.id) ? { ...x, heap: heaps.get(x.id) } : x))
}

const thingOf = (x: Entry): YThing | undefined => ('t' in x ? x.t : 'place' in x ? x.place.t : 'event' in x ? x.event.t : 'task' in x ? x.task.t : 'fact' in x ? x.fact.t : 'topic' in x ? x.topic.t : undefined)
const added = (x: Entry) => (thingOf(x)?.get('createdAt') as number | undefined) || undefined
const fileAt = (m: Shown | undefined) => (!m ? undefined : 'at' in m ? (m.at as number) : sortTime(m as Media))
/** When it was: an event begins, a task is due, a photo was taken. Everything else: when it was added. */
function timeOf(x: Tile): number | undefined {
  if (x.heap) return timeOf(x.heap.list[0])
  if (x.part === 'event') return startsAt(x.event) ?? undefined
  if (x.part === 'task') return dueAt(x.task) ?? added(x)
  if (x.part === 'fact') return x.fact.at || added(x)
  if (x.part === 'file') return fileAt(x.m)
  return thingOf(x) ? added(x) : fileAt(mediaOf(x.id))
}
/** The month it stands under; '' without a date. */
const monthOf = (x: Tile) => (x.part === 'event' ? monthOfEvent(x.event) : isFile(x) ? monthOfFile((x.m ?? mediaOf(x.id) ?? { at: 0 }) as Media | { at: number }) : monthAt(timeOf(x)))
/** What it is sorted by; the name of a file is none. */
function nameOf(x: Entry): string {
  if (x.part === 'person' || x.part === 'org') return x.name
  if (x.part === 'place') return placeTitle(x.place)
  if (x.part === 'topic') return x.topic.name
  if (x.part === 'event') return x.event.title
  if (x.part === 'task') return x.task.title
  if (x.part === 'fact') return x.fact.text
  const m = mediaOf(x.id)
  return m ? givenTitle(m) : ''
}
/** The kinds of files, in the order they stand in. */
const KIND_LABELS: Record<DocKind, string> = { image: tr('common.photos'), video: tr('documents.videos'), pdf: 'PDFs', table: tr('documents.tables'), text: tr('documents.texts'), audio: tr('common.audio'), file: tr('documents.others') }
export const KINDS = DOC_KINDS.map((kind) => ({ kind, label: KIND_LABELS[kind] }))

/** The labels in the order they stand in: first those somebody gave, then what the app sees on many pictures. Colours are none, as with the stacks. */
const labelsInOrder = (doc: Y.Doc) => orgCategories(doc).filter((c) => !COLOR_LABELS.has(c.id)).sort((a, b) => Number(PLAIN_LABELS.has(a.id)) - Number(PLAIN_LABELS.has(b.id)) || collator.compare(a.label, b.label))

/** What is under which label; what has several is under each of them, what has none under ''. */
function byLabel(doc: Y.Doc, all: Tile[], more: More | undefined) {
  const out = new Map<string, Tile[]>()
  // one that is not meant for photos counts only where somebody gave it
  const far = new Map<string, string[]>(), rows = new Map(more?.labels.map(([label, all, hand]) => [label, { all, hand }]))
  for (const c of orgCategories(doc)) for (const id of rows.get(c.id)?.[c.uses.includes('media') ? 'all' : 'hand'] ?? []) far.set(id, [...(far.get(id) ?? []), c.id])
  for (const x of all) {
    const t = thingOf(x), m = t ? undefined : x.m && 'mime' in x.m ? (x.m as Media) : x.m ? undefined : mediaOf(x.id)
    const ids = t ? categoriesOf(doc, t).map((c) => c.id) : m ? labelsOn(doc, m).map((l) => l.id) : (far.get(x.id) ?? []), some = [...new Set(ids)].filter((id) => !COLOR_LABELS.has(id))
    for (const id of some.length ? some : ['']) {
      if (!out.has(id)) out.set(id, [])
      out.get(id)!.push(x)
    }
  }
  return out
}

/** The stacks are waited for only this long, in ms: then all of it is shown side by side until they come. */
const PATIENCE = 1000
function useLate(waiting: boolean) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLate(true), PATIENCE)
    return () => clearTimeout(timer)
  }, [waiting])
  return late
}

const BY_NAME: GridSort = { by: 'name', desc: false }
type Away = (x: Tile) => number | undefined
/** How far away something is, in metres; of a stack the nearest on it. */
const awayIn = (where: ReturnType<typeof whereabouts>): Away => (x) => {
  const m = (x.heap?.list ?? [x]).reduce((n, e) => Math.min(n, where(e.id).metres ?? Infinity), Infinity)
  return m === Infinity ? undefined : m
}

/**
 * All of a view (`whole`), or what lies on a stack that is open (`pile`). That has no headings, only on a stack by
 * kind. `look`: how the view shows it; `list`: the files; `stacked`: all lies on stacks; `parts`: everything else, also what is not shown; `mine`: one's own card, on top of all;
 * `fresh`: what was added here just now, which stays there whatever it is sorted by; `here`: where one is, as far as that is known and asked for.
 */
export function useGridParts({ whole, pile, look, stacked: asked, trash, list, parts, fileKind, mine, fresh, here }: { whole: boolean; pile: string; look: GridLook; stacked: boolean; trash: boolean; list: Shown[]; parts: Map<Part, Entry[]>; fileKind: (m: Shown) => DocKind; mine?: Entry; fresh?: Entry[]; here?: LngLat }) {
  const { doc, filter, user } = useApp()
  const { by: chosen, sort: asks, parts: shows, kinds } = look
  // until it is known how far away things are they stand by their name
  const far = asks.by === 'distance', sort = far && !here ? BY_NAME : asks, group = whole && (!pile || chosen === 'kind') ? chosen : 'none'
  // under a heading that says when or what, a stack has in it only what belongs there
  const by = group === 'date' ? 'date' : group === 'label' ? 'labels' : look.piles
  // by date only what has one lies on stacks: people need not wait for them
  const stacked = asked && (by !== 'date' || kinds.length > 0 || shows.some((p) => !UNDATED.includes(p)))
  const items = usePile(doc, pile, stacked, { files: true, all: true, by }), late = useLate(stacked && !items), wait = stacked && !items && !late
  const more = useMore(sort.by === 'name' || sort.by === 'familyName' || sort.by === 'updated' || sort.by === 'created' || group === 'label', trash)
  const spots = useSpots(group === 'place' || (far && !!here), trash), geo = useGeoVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const where = useMemo(() => whereabouts(doc, { here: far ? here : undefined, spots }), [doc, far, here, spots, parts, list, geo])
  const sections = useMemo((): Section[] => {
    // until the stacks are there nothing is shown that would jump onto one
    if (wait) return []
    const files = list.map(fileTile), others: Tile[] = SHOWN_PARTS.filter((p) => shows.includes(p)).flatMap((p) => parts.get(p) ?? []), all = [...others, ...files]
    const section = (key: string, title: string, list: Tile[], items: (string | Pile)[] | undefined, keep = false) => ({ key, title, n: list.length, tiles: onStacks(list, items, keep) })
    if (group === 'none') {
      const one = section('', '', all, items)
      if (sort.by !== 'distance') return [one]
      const away = awayIn(where), some = (key: string, title: string, known: boolean): Section[] => {
        const tiles = one.tiles.filter((x) => (away(x) !== undefined) === known)
        return tiles.length ? [{ key, title, n: tiles.reduce((n, x) => n + (x.heap?.list.length ?? 1), 0), tiles }] : []
      }
      return [...some('', '', true), ...some('place:', tr('common.unknown'), false)]
    }
    if (group === 'kind') return PARTS.map((p) => section(p, PART_NAMES[p], p === 'file' ? files : shows.includes(p) ? (parts.get(p) ?? []) : [], items)).filter((s) => s.n)
    if (group === 'date') {
      const lying = spread(all, items ?? [], monthOf)
      return monthsInOrder(lying.keys(), sort.by === 'date' && !sort.desc).map((key) => section(`date:${key}`, monthTitle(key) || tr('common.no-date'), lying.get(key)!.list, stacked ? lying.get(key)!.items : undefined, true))
    }
    if (group === 'place') {
      const away = awayIn(where), lying = spread(all, items ?? [], (x) => where(x.id).title.toLowerCase())
      const places = [...lying].map(([key, { list, items }]) => ({ key, title: where(list[0].id).title, metres: sort.by === 'distance' ? list.reduce((n: number | undefined, x) => Math.min(n ?? Infinity, away(x) ?? Infinity), undefined) : undefined, list, items }))
      return placesInOrder(places.map((p) => ({ ...p, metres: p.metres === Infinity ? undefined : p.metres })), sort).map(({ key, title, list, items }) => section(`place:${key}`, title || tr('common.unknown'), list, stacked ? items : undefined, true))
    }
    const under = byLabel(doc, all, more), piles = new Map(items?.flatMap((x) => (typeof x !== 'string' && pileKind(x.id) === 'label' ? [[pileOf(x.id), x.items] as const] : [])))
    const rest = items?.filter((x) => typeof x === 'string' || pileKind(x.id) !== 'label')
    return [...labelsInOrder(doc), { id: '', label: tr('everything.no-label') }].flatMap(({ id, label }) => {
      const list = under.get(id)
      return list ? [section(`label:${id}`, label, list, id ? piles.get(id) : rest)] : []
    })
  }, [doc, group, sort, parts, shows, list, items, wait, stacked, more, where])

  const heaps = useMemo(() => new Map(sections.flatMap((s) => s.tiles.flatMap((x) => (x.heap ? [[x.heap.pile.id, x.heap] as const] : [])))), [sections])
  const names = usePileNames(heaps)
  // what was looked for by a picture has the best first
  const order = sort.by === 'relevant' && pictureIn(filter) ? null : sort, byName = order?.by === 'name' || order?.by === 'familyName'
  // as in the list: what one opens here moves up only the next time
  const me = resolveWho(doc, user), counted = useUsageLoaded()
  const shown = useMemo((): GridPart[] => {
    const rows = new Map(more?.rows.map(([id, title, created, updated]) => [id, { title, created, updated }]))
    const fileKeys = (m: Shown) => ('mime' in m ? { created: (m as Media).createdAt, updated: (m as Media).updatedAt } : rows.get(m.id))
    const kindAt = (x: Tile) => PARTS.indexOf(x.part) + (x.m ? KINDS.findIndex((k) => k.kind === fileKind(x.m!)) / 10 : 0)
    const now = Date.now(), fromNow = (x: Tile) => ((at) => (at === undefined ? undefined : Math.abs(at - now)))(timeOf(x)), away = awayIn(where)
    // facts among themselves are in the order of the page they were asked for from
    const page = filter.tokens.length === 1 && filter.tokens[0].k === 'thing' ? filter.tokens[0].id : ''
    const nowAll = order?.by === 'relevant' ? matters(doc, me) : undefined, ofFact = nowAll && !kinds.length && shows.join() === 'fact' ? factScore(doc, me, page) : undefined
    const much = (e: Entry) => (ofFact && e.part === 'fact' ? ofFact(e.fact) : (nowAll?.of(e.id) ?? 0))
    /** Only what is asked for: a name can take a moment to find. */
    const keys = (x: Tile): Keys => {
      if (order?.by === 'relevant') {
        // a stack is as relevant as the best on it
        return { relevant: (x.heap?.list ?? [x]).reduce((n, e) => Math.max(n, much(e)), 0), away: fromNow(x) }
      }
      if (order?.by === 'date') return { at: timeOf(x) }
      if (order?.by === 'distance') return { distance: away(x) }
      if (order?.by === 'kind') return { kind: kindAt(x.heap?.list[0] ?? x) }
      const name = order?.by === 'name' || order?.by === 'familyName' ? (x.heap ? names.get(x.heap.pile.id)?.title : x.m && !('mime' in x.m) ? rows.get(x.id)?.title : nameOf(x)) : ''
      // files without a title are among themselves by when they were
      if (byName && !name?.trim()) return { name: '', familyName: '', away: fromNow(x) }
      if (order?.by === 'name') return { name }
      if (order?.by === 'familyName') return { familyName: x.part === 'person' && !x.heap && val(x.t, 'familyName') ? `${val(x.t, 'familyName')} ${name}` : name }
      const newest = (of: 'created' | 'updated') => (x.heap?.list ?? [x]).reduce((n, e) => {
        const m = isFile(e) ? (e.m ?? mediaOf(e.id)) : undefined
        return Math.max(n, (m ? fileKeys(m)?.[of] : (thingOf(e)?.get(of === 'created' ? 'createdAt' : 'updatedAt') as number | undefined)) ?? added(e) ?? 0)
      }, 0) || undefined
      return { created: newest('created'), updated: newest('updated') }
    }
    /** The labels between them; none where the heading says it already, or where their order is none of letters, months or kinds. */
    const marked = (key: string, tiles: Tile[]): Mark[] | undefined => {
      if (!order || order.by === 'relevant') return undefined
      if (byName) {
        const names = tiles.map((x) => keys(x)[order.by as 'name' | 'familyName']), none = names.findIndex((name) => !name)
        return [...lettersOf(names).map(({ letter, at }) => ({ label: letter, at })), ...(none < 0 ? [] : [{ label: tr('common.no-title'), at: none, wide: true, sign: '–' }])]
      }
      if (order.by === 'kind') {
        if (group === 'kind' && key !== 'file') return undefined
        return marksOf(tiles.map((top) => top.heap?.list[0] ?? top).map((x) => (x.part === 'file' && x.m ? KINDS.find((k) => k.kind === fileKind(x.m!))!.label : PART_NAMES[x.part])))
      }
      if (order.by === 'distance') return group === 'place' || key === 'place:' ? undefined : marksOf(tiles.map(away).map((m) => (m === undefined ? tr('common.unknown') : tr('area.radius', { m: metresText(circleAround(m)) }))))
      if (group === 'date') return undefined
      return marksOf(tiles.map((x) => monthTitle(order.by === 'date' ? monthOf(x.heap?.list[0] ?? x) : monthAt(keys(x)[order.by as 'updated' | 'created'])) || tr('common.no-date')))
    }
    let shown = sections.map((s): GridPart => {
      const tiles = order ? inOrder(s.tiles, order, keys) : s.tiles
      return { ...s, tiles, marks: marked(s.key, tiles) }
    })
    if (fresh?.length) {
      const ids = new Set(fresh.map((x) => x.id)), rest = shown.map((s) => (s.tiles.some((x) => !x.heap && ids.has(x.id)) ? { ...s, tiles: s.tiles.filter((x) => x.heap || !ids.has(x.id)) } : s)), [first, ...others] = rest
      shown = first && !first.title ? [{ ...first, tiles: [...fresh, ...first.tiles], marks: marked(first.key, first.tiles)?.map((m) => ({ ...m, at: m.at + fresh.length })) }, ...others] : [{ key: 'fresh', title: '', n: fresh.length, tiles: fresh }, ...rest]
    }
    if (!mine || !shown.length) return shown
    const [first, ...rest] = shown, own: Tile = { ...mine, mine: true }
    // above the headings, if there are any
    if (first.title) return [{ key: 'mine', title: '', n: 1, tiles: [own] }, ...shown]
    // by name it also stays where one looks for it
    const tiles = byName ? first.tiles : first.tiles.filter((x) => x.heap || x.id !== mine.id)
    return [{ ...first, tiles: [own, ...tiles], marks: (byName ? first.marks : marked(first.key, tiles))?.map((m) => ({ ...m, at: m.at + 1 })) }, ...rest]
  }, [sections, group, order?.by, order?.desc, more, fileKind, me, counted, mine, fresh, filter.tokens, shows, kinds, where, byName ? names : null]) // eslint-disable-line react-hooks/exhaustive-deps
  return { shown, names, /** the stacks, or what is known of older photos, are still to come */ wait: wait || (group === 'label' && !hasAll() && !more) }
}
