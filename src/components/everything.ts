import { tr } from '@/i18n'
import { useCallback, useMemo } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { documents, guideOf, notes, recipes } from '@/model/documents'
import { eventOf, type EventInfo } from '@/model/events'
import { others, type Part, type Topic } from '@/model/everything'
import { factsOf, liveFacts, type Fact } from '@/model/facts'
import { filteredIds, pileIn } from '@/model/filter'
import { DOC_KINDS, docKind, isDocument, isNote, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useManyPhotos, useVideos, withPhotos, type Shown } from '@/model/mediaMany'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { displayName, getThing, kindOf } from '@/model/ops'
import { placeInfo, type PlaceInfo } from '@/model/places'
import { getRoots, KIND, type YThing } from '@/model/schema'
import { taskOf, type TaskInfo } from '@/model/tasks'
import { useInPile } from '@/model/stacked'

/*
 * What address book, files, notes and recipes show: everything there is, by what it is (model/everything.ts), as the
 * search leaves it. Which of it, each of these views says for itself (model/gridViews.ts).
 */

/** What each part is called, over its entries and at its switch. */
export const PART_NAMES: Record<Part, string> = { person: tr('common.persons'), org: tr('common.orgs'), place: tr('common.places'), event: tr('common.events'), task: tr('common.tasks'), fact: tr('common.facts'), topic: tr('common.things'), recipe: tr('views.recipes'), note: tr('common.notes'), file: tr('common.files') }

/** One entry: something of the address book, or a file (in the grid also one on a stack). */
export type Entry =
  | { part: 'person' | 'org'; id: string; t: YThing; name: string }
  | { part: 'place'; id: string; place: PlaceInfo }
  | { part: 'event'; id: string; event: EventInfo }
  | { part: 'task'; id: string; task: TaskInfo }
  | { part: 'fact'; id: string; fact: Fact }
  | { part: 'topic'; id: string; topic: Topic }
  | { part: 'recipe' | 'note' | 'file'; id: string }

/** The entry with this id, whatever it is: of the address book, a photo or a file. Undefined: there is none, or not yet. */
export function entryOf(doc: Y.Doc, id: string): Entry | undefined {
  const m = mediaOf(id), t = getThing(doc, id)
  // a fact is a document too, with the same id (model/facts.ts)
  if (m && !m.props.fact) return { part: isNote(m) ? 'note' : guideOf(m)?.kind === 'recipe' ? 'recipe' : 'file', id }
  switch (t && kindOf(t)) {
    case KIND.person:
    case KIND.org:
      return { part: kindOf(t) === KIND.org ? 'org' : 'person', id, t: t!, name: displayName(t) }
    case KIND.place:
      return { part: 'place', id, place: placeInfo(doc, id, t) }
    case KIND.event:
      return { part: 'event', id, event: eventOf(id, t!) }
    case KIND.task:
      return { part: 'task', id, task: taskOf(id, t!) }
    case KIND.topic:
      return { part: 'topic', id, topic: { id, t: t!, name: displayName(t), facts: factsOf(doc, id).length } }
    case KIND.fact: {
      const fact = liveFacts(doc).find((f) => f.id === id)
      return fact && { part: 'fact', id, fact }
    }
  }
}

/**
 * Everything besides the files, by what it is, as the search leaves it. `on` false:
 * nothing (a stack of files).
 */
export function useParts(on = true): Map<Part, Entry[]> {
  const { doc, filter: asked, view } = useApp(), trash = view === 'trash'
  // what lies on the stack that is open sorts out the view
  const filter = useMemo(() => (pileIn(asked) ? { ...asked, tokens: asked.tokens.filter((t) => t.k !== 'pile') } : asked), [asked])
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  return useMemo(() => {
    const found = new Map<Part, Entry[]>()
    if (!on) return found
    const things = getRoots(doc).things
    const all = filteredIds(doc, filter, { trash }).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) }))
    for (const part of ['person', 'org'] as const) found.set(part, all.filter((x) => kindOf(x.t) === KIND[part]).map((x) => ({ part, ...x })))
    const { places, events, tasks, facts, topics } = others(doc, filter, { trash })
    found.set('place', places.map((place) => ({ part: 'place', id: place.id, place })))
    found.set('event', events.map((event) => ({ part: 'event', id: event.id, event })))
    found.set('task', tasks.map((task) => ({ part: 'task', id: task.id, task })))
    found.set('fact', facts.map((fact) => ({ part: 'fact', id: fact.id, fact })))
    found.set('topic', topics.map((topic) => ({ part: 'topic', id: topic.id, topic })))
    found.set('recipe', filteredMedia(doc, filter, recipes(trash)).map((m) => ({ part: 'recipe', id: m.id })))
    found.set('note', filteredMedia(doc, filter, notes(trash)).map((m) => ({ part: 'note', id: m.id })))
    return found
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, on])
}

/**
 * Every file the search leaves, photos and videos too, the newest first. `pile`: only what lies in this stack; `whole`:
 * without the recipes, which stand on their own there; `kinds`: only these. `all`: of every kind, with how many there
 * are of each (`counts`).
 */
export function useFiles({ pile, whole, kinds }: { pile: string; whole: boolean; kinds: DocKind[] }) {
  const { doc, filter, view } = useApp(), trash = view === 'trash'
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // older photos are not in memory: the server of this browser knows them
  const photos = useManyPhotos(doc, filter, trash, version), inside = useInPile(doc, pile)
  // recipes have entries of their own, also a photo of one
  const cooked = useMemo(() => {
    const list = whole ? recipes(trash) : []
    return Object.assign(new Set(list.map((m) => m.id)), { photos: list.some((m) => !isDocument(m)) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whole, trash, version, media, texts])
  const rest = useMemo(() => {
    const list = filteredMedia(doc, filter, documents(trash).filter((m) => !isNote(m) && !cooked.has(m.id)))
    return pile ? list.filter((m) => inside?.has(m.id)) : list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, pile, inside, cooked])
  const all = useMemo(() => withPhotos(cooked.photos ? photos.list.filter((m) => !cooked.has(m.id)) : photos.list, rest), [cooked, rest, photos.list])
  const videos = useVideos(true)
  const fileKind = useCallback((m: Shown): DocKind => ('mime' in m ? docKind(m as Media) : videos?.has(m.id) ? 'video' : 'image'), [videos])
  const list = useMemo(() => (kinds.length < DOC_KINDS.length ? all.filter((m) => kinds.includes(fileKind(m))) : all), [all, kinds, fileKind])
  const counts = useMemo(() => {
    const n = new Map<DocKind, number>()
    for (const m of all) n.set(fileKind(m), (n.get(fileKind(m)) ?? 0) + 1)
    return n
  }, [all, fileKind])
  return { all, list, counts, fileKind, inside, loading: photos.busy }
}
