import { useMemo } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { docTitle } from '@/model/documents'
import { startsAt } from '@/model/events'
import { PARTS, type Part } from '@/model/everything'
import { dueAt, inOrder, monthAt, monthOfEvent, monthOfFile, monthsInOrder, monthTitle, spread, type Keys } from '@/model/gridOrder'
import { pictureIn } from '@/model/filter'
import { sortTime, type DocKind, type Media } from '@/model/media'
import type { More } from '@/model/mediaFar'
import { COLOR_LABELS, labelsOn, PLAIN_LABELS } from '@/model/mediaLabels'
import { useMore, type Shown } from '@/model/mediaMany'
import { hasAll, mediaOf } from '@/model/mediaStore'
import { collator } from '@/model/ops'
import { heap, pileKind, pileOf, type Heap, type Pile } from '@/model/piles'
import { categoriesOf, orgCategories, placeTitle } from '@/model/places'
import type { YThing } from '@/model/schema'
import { usePile } from '@/model/stacked'
import { useUi } from '@/state/ui'
import { PART_NAMES, type Entry } from '../everything'
import { usePileNames } from '../photo/Stacks'

/* What stands in the grid, from top to bottom: its headings with their tiles, grouped and sorted as its view options say. */

/** An entry with what a file needs besides: what is known of it, and the stack it lies on top of. */
export type Tile = Entry & { m?: Shown; heap?: Heap<Shown> }
/** `title`: '' where nothing is grouped. */
export type GridPart = { key: string; title: string; /** how many there are, each of a stack too */ n: number; folded: boolean; tiles: Tile[] }
/** The same before it is sorted. */
type Section = { key: string; title: string; n: number; tiles: Tile[] }

const NO_STACKS = new Map<string, string[]>()
/** The files with those on stacks as one. */
function tilesOf(list: Shown[], items: (string | Pile)[] | undefined, keep = false): Tile[] {
  const { list: shown, heaps } = items ? heap(list, items, NO_STACKS, keep) : { list, heaps: new Map<string, Heap<Shown>>() }
  return shown.map((m) => ({ part: 'file', id: m.id, m, heap: heaps.get(m.id) }))
}

const thingOf = (x: Entry): YThing | undefined => ('t' in x ? x.t : 'place' in x ? x.place.t : 'event' in x ? x.event.t : 'task' in x ? x.task.t : 'fact' in x ? x.fact.t : 'topic' in x ? x.topic.t : undefined)
const added = (x: Entry) => (thingOf(x)?.get('createdAt') as number | undefined) || undefined
const fileAt = (m: Shown | undefined) => (!m ? undefined : 'at' in m ? (m.at as number) : sortTime(m as Media))
/** When it was: an event begins, a task is due, a photo was taken. Everything else: when it was added. */
function timeOf(x: Tile): number | undefined {
  if (x.part === 'event') return startsAt(x.event) ?? undefined
  if (x.part === 'task') return dueAt(x.task) ?? added(x)
  if (x.part === 'fact') return x.fact.at || added(x)
  if (x.part === 'file') return fileAt(x.heap?.list[0] ?? x.m)
  return thingOf(x) ? added(x) : fileAt(mediaOf(x.id))
}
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
function byLabel(doc: Y.Doc, others: Entry[], files: Shown[], more: More | undefined) {
  const out = new Map<string, { others: Entry[]; files: Shown[] }>()
  const put = (ids: string[], f: (group: { others: Entry[]; files: Shown[] }) => void) => {
    const some = [...new Set(ids)].filter((id) => !COLOR_LABELS.has(id))
    for (const id of some.length ? some : ['']) {
      if (!out.has(id)) out.set(id, { others: [], files: [] })
      f(out.get(id)!)
    }
  }
  for (const x of others) {
    const t = thingOf(x), m = t ? undefined : mediaOf(x.id)
    put((t ? categoriesOf(doc, t) : m ? labelsOn(doc, m) : []).map((c) => c.id), (g) => g.others.push(x))
  }
  // one that is not meant for photos counts only where somebody gave it
  const far = new Map<string, string[]>(), rows = new Map(more?.labels.map(([label, all, hand]) => [label, { all, hand }]))
  for (const c of orgCategories(doc)) for (const id of rows.get(c.id)?.[c.uses.includes('media') ? 'all' : 'hand'] ?? []) far.set(id, [...(far.get(id) ?? []), c.id])
  for (const m of files) put('mime' in m ? labelsOn(doc, m as Media).map((l) => l.id) : (far.get(m.id) ?? []), (g) => g.files.push(m))
  return out
}

/**
 * The grid with everything (`whole`), the files of a stack that is open (`pile`) or the notes: only the first has
 * headings. `list`: the files; `stacked`: they lie on stacks; `parts`: everything else, `out`: the kinds that are left out.
 */
export function useGridParts({ whole, pile, stacked, trash, list, parts, out, fileKind }: { whole: boolean; pile: string; stacked: boolean; trash: boolean; list: Shown[]; parts: Map<Part, Entry[]>; out: string[]; fileKind: (m: Shown) => DocKind }) {
  const { doc, filter } = useApp()
  const chosen = useUi((u) => u.gridGroup), group = whole ? chosen : 'none', sort = useUi((u) => u.gridSort), folded = useUi((u) => u.partsFolded), docsBy = useUi((u) => u.docsBy)
  // under a heading that says when or what, a stack has in it only what belongs there
  const by = group === 'date' ? 'date' : group === 'label' ? 'labels' : docsBy
  const items = usePile(doc, pile, stacked, { files: true, by }), wait = stacked && !items
  const more = useMore(sort.by === 'name' || sort.by === 'updated' || sort.by === 'created' || group === 'label', trash)
  const sections = useMemo((): Section[] => {
    const files = wait ? [] : list, others = PARTS.filter((p) => p !== 'file' && !out.includes(p)).flatMap((p) => parts.get(p) ?? [])
    const section = (key: string, title: string, others: Entry[], files: Shown[], items: (string | Pile)[] | undefined, keep = false) => ({ key, title, n: others.length + files.length, tiles: [...others, ...tilesOf(files, items, keep)] })
    if (group === 'none') return [section('', '', others, files, items)]
    if (group === 'kind') return PARTS.map((p) => section(p, PART_NAMES[p], p === 'file' || out.includes(p) ? [] : (parts.get(p) ?? []), p === 'file' ? files : [], items)).filter((s) => s.n)
    if (group === 'date') {
      const at = new Map<string, Entry[]>()
      for (const x of others) {
        const key = x.part === 'event' ? monthOfEvent(x.event) : x.part === 'recipe' || x.part === 'note' ? monthOfFile(mediaOf(x.id) ?? { at: 0 }) : monthAt(timeOf(x))
        if (at.has(key)) at.get(key)!.push(x)
        else at.set(key, [x])
      }
      const lying = spread(files, items ?? [], (m) => monthOfFile(m as Media | { at: number }))
      return monthsInOrder(new Set([...at.keys(), ...lying.keys()]), sort.by === 'date' && !sort.desc).map((key) => section(`date:${key}`, monthTitle(key) || tr('common.no-date'), at.get(key) ?? [], lying.get(key)?.list ?? [], stacked ? lying.get(key)?.items : undefined, true))
    }
    const under = byLabel(doc, others, files, more), piles = new Map(items?.flatMap((x) => (typeof x !== 'string' && pileKind(x.id) === 'label' ? [[pileOf(x.id), x.items] as const] : [])))
    const rest = items?.filter((x) => typeof x === 'string' || pileKind(x.id) !== 'label')
    return [...labelsInOrder(doc), { id: '', label: tr('everything.no-label') }].flatMap(({ id, label }) => {
      const g = under.get(id)
      return g ? [section(`label:${id}`, label, g.others, g.files, id ? piles.get(id) : rest)] : []
    })
  }, [doc, group, sort, parts, out, list, items, wait, stacked, more])

  const heaps = useMemo(() => new Map(sections.filter((s) => !folded.includes(s.key)).flatMap((s) => s.tiles.flatMap((x) => (x.heap ? [[x.heap.pile.id, x.heap] as const] : [])))), [sections, folded])
  const names = usePileNames(heaps)
  // mixed, each in the order of its own kind says nothing; what was looked for by a picture has the best first
  const order = sort.by === 'auto' && whole && group !== 'kind' && !pictureIn(filter) ? ({ by: 'date', desc: true } as const) : sort
  const shown = useMemo((): GridPart[] => {
    const rows = new Map(more?.rows.map(([id, name, created, updated]) => [id, { name: name.replace(/\.[a-z0-9]{1,5}$/i, '') || name, created, updated }]))
    const fileKeys = (m: Shown) => ('mime' in m ? { created: (m as Media).createdAt, updated: (m as Media).updatedAt } : rows.get(m.id))
    /** Only what is asked for: a name can take a moment to find. */
    const keys = (x: Tile): Keys => {
      if (order.by === 'date') return { at: timeOf(x) }
      if (order.by === 'kind') return { kind: PARTS.indexOf(x.part) + (x.m ? KIND_ORDER.indexOf(fileKind(x.heap ? x.heap.list[0] : x.m)) / 10 : 0) }
      if (order.by === 'name') return { name: x.heap ? names.get(x.heap.pile.id)?.title : x.m && !('mime' in x.m) ? rows.get(x.id)?.name : nameOf(x) }
      const all = x.part === 'file' || x.part === 'recipe' || x.part === 'note' ? (x.heap?.list ?? [x.m ?? mediaOf(x.id)]).flatMap((m) => (m ? (fileKeys(m) ?? []) : [])) : []
      const newest = (of: 'created' | 'updated') => (all.length ? all.reduce((n, k) => Math.max(n, k[of]), 0) : ((thingOf(x)?.get(of === 'created' ? 'createdAt' : 'updatedAt') as number | undefined) ?? added(x)))
      return { created: newest('created'), updated: newest('updated') }
    }
    return sections.map((s) => {
      const closed = !!s.title && folded.includes(s.key)
      return { ...s, folded: closed, tiles: closed ? [] : inOrder(s.tiles, order, keys) }
    })
  }, [sections, folded, order.by, order.desc, more, fileKind, order.by === 'name' ? names : null]) // eslint-disable-line react-hooks/exhaustive-deps
  const stacks = useMemo(() => sections.some((s) => s.tiles.some((x) => x.heap)), [sections])
  return { shown, names, /** there are stacks among them */ stacks, /** the stacks, or what is known of older photos, are still to come */ wait: wait || (group === 'label' && !hasAll() && !more) }
}
