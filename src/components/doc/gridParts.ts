import { useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { lettersOf } from '@/lib/letterIndex'
import { docTitle } from '@/model/documents'
import { startsAt } from '@/model/events'
import { PARTS, type Part } from '@/model/everything'
import { filePick } from '@/model/picks'
import { dueAt, inOrder, monthAt, monthOfEvent, monthOfFile, monthsInOrder, monthTitle, spread, type Keys } from '@/model/gridOrder'
import { pictureIn } from '@/model/filter'
import { sortTime, type DocKind, type Media } from '@/model/media'
import type { More } from '@/model/mediaFar'
import { COLOR_LABELS, labelsOn, PLAIN_LABELS } from '@/model/mediaLabels'
import { useMore, type Shown } from '@/model/mediaMany'
import { hasAll, mediaOf } from '@/model/mediaStore'
import { collator, resolveWho, val } from '@/model/ops'
import { heap, pileKind, pileOf, type Heap, type Pile } from '@/model/piles'
import { categoriesOf, orgCategories, placeTitle } from '@/model/places'
import type { YThing } from '@/model/schema'
import { usePile } from '@/model/stacked'
import { relevance, relevanceOfFiles, useUsageLoaded } from '@/model/usage'
import { useUi } from '@/state/ui'
import { PART_NAMES, type Entry } from '../everything'
import { usePileNames } from '../photo/Stacks'

/* What stands in the grid, from top to bottom: its headings with their tiles, grouped and sorted as its view options say. */

/** An entry with what a file needs besides: what is known of it, and the stack it lies on top of. */
export type Tile = Entry & { m?: Shown; heap?: Heap<Tile>; /** one's own card, which also stands on top of all */ mine?: true }
/** `title`: '' where nothing is grouped. */
export type GridPart = { key: string; title: string; /** how many there are, each of a stack too */ n: number; folded: boolean; tiles: Tile[]; /** sorted by name: the letters to jump to, and the first tile of each */ letters?: { letter: string; at: number }[] }
/** A recipe, a note or any other file. */
export const isFile = (x: Entry) => x.part === 'recipe' || x.part === 'note' || x.part === 'file'
/** What is chosen with it: of a stack everything on it. */
export const picksOf = (x: Tile): string[] => (x.heap?.list ?? [x]).map((e) => (isFile(e) ? filePick(e.id) : e.id))
/** The same before it is sorted. */
type Section = { key: string; title: string; n: number; tiles: Tile[] }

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
function nameOf(x: Entry): string {
  if (x.part === 'person' || x.part === 'org') return x.name
  if (x.part === 'place') return placeTitle(x.place)
  if (x.part === 'topic') return x.topic.name
  if (x.part === 'event') return x.event.title
  if (x.part === 'task') return x.task.title
  if (x.part === 'fact') return x.fact.text
  const m = mediaOf(x.id)
  return m ? docTitle(m) : ''
}
const KIND_ORDER: DocKind[] = ['image', 'video', 'pdf', 'table', 'text', 'audio', 'file']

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

/**
 * The grid with everything (`whole`), what lies on a stack that is open (`pile`) or the notes. Those have no headings,
 * only on a stack by kind. `list`: the files; `stacked`: all lies on stacks; `parts`: everything else, `out`: the kinds that are left out; `mine`: one's own card, on top of all.
 */
export function useGridParts({ whole, pile, stacked, trash, list, parts, out, fileKind, mine }: { whole: boolean; pile: string; stacked: boolean; trash: boolean; list: Shown[]; parts: Map<Part, Entry[]>; out: string[]; fileKind: (m: Shown) => DocKind; mine?: Entry }) {
  const { doc, filter, user } = useApp()
  const chosen = useUi((u) => u.gridBy), group = whole && (!pile || chosen === 'kind') ? chosen : 'none', sort = useUi((u) => u.gridSort), folded = useUi((u) => u.partsFolded), docsBy = useUi((u) => u.docsBy)
  // under a heading that says when or what, a stack has in it only what belongs there
  const by = group === 'date' ? 'date' : group === 'label' ? 'labels' : docsBy
  const items = usePile(doc, pile, stacked, { files: true, all: true, by }), late = useLate(stacked && !items), wait = stacked && !items && !late
  const more = useMore(sort.by === 'name' || sort.by === 'familyName' || sort.by === 'updated' || sort.by === 'created' || group === 'label', trash)
  const sections = useMemo((): Section[] => {
    // until the stacks are there nothing is shown that would jump onto one
    if (wait) return []
    const files = list.map(fileTile), others: Tile[] = PARTS.filter((p) => p !== 'file' && !out.includes(p)).flatMap((p) => parts.get(p) ?? []), all = [...others, ...files]
    const section = (key: string, title: string, list: Tile[], items: (string | Pile)[] | undefined, keep = false) => ({ key, title, n: list.length, tiles: onStacks(list, items, keep) })
    if (group === 'none') return [section('', '', all, items)]
    if (group === 'kind') return PARTS.map((p) => section(p, PART_NAMES[p], p === 'file' ? files : out.includes(p) ? [] : (parts.get(p) ?? []), items)).filter((s) => s.n)
    if (group === 'date') {
      const lying = spread(all, items ?? [], monthOf)
      return monthsInOrder(lying.keys(), sort.by === 'date' && !sort.desc).map((key) => section(`date:${key}`, monthTitle(key) || tr('common.no-date'), lying.get(key)!.list, stacked ? lying.get(key)!.items : undefined, true))
    }
    const under = byLabel(doc, all, more), piles = new Map(items?.flatMap((x) => (typeof x !== 'string' && pileKind(x.id) === 'label' ? [[pileOf(x.id), x.items] as const] : [])))
    const rest = items?.filter((x) => typeof x === 'string' || pileKind(x.id) !== 'label')
    return [...labelsInOrder(doc), { id: '', label: tr('everything.no-label') }].flatMap(({ id, label }) => {
      const list = under.get(id)
      return list ? [section(`label:${id}`, label, list, id ? piles.get(id) : rest)] : []
    })
  }, [doc, group, sort, parts, out, list, items, wait, stacked, more])

  const heaps = useMemo(() => new Map(sections.filter((s) => !folded.includes(s.key)).flatMap((s) => s.tiles.flatMap((x) => (x.heap ? [[x.heap.pile.id, x.heap] as const] : [])))), [sections, folded])
  const names = usePileNames(heaps)
  // what was looked for by a picture has the best first
  const order = sort.by === 'relevant' && pictureIn(filter) ? null : sort, byName = order?.by === 'name' || order?.by === 'familyName'
  // as in the list: what one opens here moves up only the next time
  const me = resolveWho(doc, user), counted = useUsageLoaded()
  const ofFile = useMemo(() => relevanceOfFiles(doc, me), [doc, me, counted]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo((): GridPart[] => {
    const rows = new Map(more?.rows.map(([id, name, created, updated]) => [id, { name: name.replace(/\.[a-z0-9]{1,5}$/i, '') || name, created, updated }]))
    const fileKeys = (m: Shown) => ('mime' in m ? { created: (m as Media).createdAt, updated: (m as Media).updatedAt } : rows.get(m.id))
    const kindAt = (x: Tile) => PARTS.indexOf(x.part) + (x.m ? KIND_ORDER.indexOf(fileKind(x.m)) / 10 : 0)
    const now = Date.now()
    const much = (e: Entry) => (isFile(e) ? ofFile(e.id) : relevance(doc, e.id, me))
    /** Only what is asked for: a name can take a moment to find. */
    const keys = (x: Tile): Keys => {
      if (order?.by === 'relevant') {
        const at = timeOf(x)
        // a stack is as relevant as the best on it
        return { relevant: (x.heap?.list ?? [x]).reduce((n, e) => Math.max(n, much(e)), 0), away: at === undefined ? undefined : Math.abs(at - now) }
      }
      if (order?.by === 'date') return { at: timeOf(x) }
      if (order?.by === 'kind') return { kind: kindAt(x.heap?.list[0] ?? x) }
      const name = order?.by === 'name' || order?.by === 'familyName' ? (x.heap ? names.get(x.heap.pile.id)?.title : x.m && !('mime' in x.m) ? rows.get(x.id)?.name : nameOf(x)) : ''
      if (order?.by === 'name') return { name }
      if (order?.by === 'familyName') return { familyName: x.part === 'person' && !x.heap && val(x.t, 'familyName') ? `${val(x.t, 'familyName')} ${name}` : name }
      const newest = (of: 'created' | 'updated') => (x.heap?.list ?? [x]).reduce((n, e) => {
        const m = isFile(e) ? (e.m ?? mediaOf(e.id)) : undefined
        return Math.max(n, (m ? fileKeys(m)?.[of] : (thingOf(e)?.get(of === 'created' ? 'createdAt' : 'updatedAt') as number | undefined)) ?? added(e) ?? 0)
      }, 0) || undefined
      return { created: newest('created'), updated: newest('updated') }
    }
    const shown = sections.map((s): GridPart => {
      const closed = !!s.title && folded.includes(s.key)
      if (closed) return { ...s, folded: closed, tiles: [] }
      const tiles = order ? inOrder(s.tiles, order, keys) : s.tiles
      return { ...s, folded: closed, tiles, letters: byName ? lettersOf(tiles.map((x) => keys(x)[order!.by as 'name' | 'familyName'])) : undefined }
    })
    if (!mine || !shown.length) return shown
    const [first, ...rest] = shown, own: Tile = { ...mine, mine: true }
    // above the headings, if there are any
    if (first.title) return [{ key: 'mine', title: '', n: 1, folded: false, tiles: [own] }, ...shown]
    // by name it also stays where one looks for it
    return [{ ...first, tiles: [own, ...(byName ? first.tiles : first.tiles.filter((x) => x.heap || x.id !== mine.id))], letters: first.letters?.map((l) => ({ ...l, at: l.at + 1 })) }, ...rest]
  }, [sections, folded, order?.by, order?.desc, more, fileKind, ofFile, mine, byName ? names : null]) // eslint-disable-line react-hooks/exhaustive-deps
  return { shown, names, /** the stacks, or what is known of older photos, are still to come */ wait: wait || (group === 'label' && !hasAll() && !more) }
}
