import { tr } from '@/i18n'
import { useCallback, useMemo } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { documents, guideOf, notes } from '@/model/documents'
import type { EventInfo } from '@/model/events'
import { others, type Part, type Topic } from '@/model/everything'
import type { Fact } from '@/model/facts'
import { filteredIds, pileIn } from '@/model/filter'
import { docKind, isNote, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useManyPhotos, useVideos, withPhotos, type Shown } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { displayName, kindOf } from '@/model/ops'
import type { PlaceInfo } from '@/model/places'
import { getRoots, KIND, type YThing } from '@/model/schema'
import type { TaskInfo } from '@/model/tasks'
import { useInPile } from '@/model/stacked'
import { useUi } from '@/state/ui'

/*
 * What the address book shows: everything there is, by what it is (model/everything.ts), as the search leaves it
 * and without the kinds that are switched off.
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

/**
 * Everything besides the files, by what it is, as the search leaves it. `on` false:
 * nothing (a stack of files, the notes).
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
    found.set('recipe', filteredMedia(doc, filter, documents(trash).filter((m) => guideOf(m)?.kind === 'recipe')).map((m) => ({ part: 'recipe', id: m.id })))
    found.set('note', filteredMedia(doc, filter, notes(trash)).map((m) => ({ part: 'note', id: m.id })))
    return found
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, on])
}

/**
 * Every file the search leaves, photos and videos too, the newest first. `sheets`: the notes instead; `pile`: only what
 * lies in this stack; `whole`: without the recipes, which stand on their own there. `all`: before kinds are switched off,
 * with how many there are of each (`counts`).
 */
export function useFiles({ pile = '', sheets = false, whole = false, on = true }: { pile?: string; sheets?: boolean; whole?: boolean; /** false: none are asked for */ on?: boolean }) {
  const { doc, filter, view } = useApp(), trash = view === 'trash', hidden = useUi((u) => u.docsHidden)
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // older photos are not in memory: the server of this browser knows them
  const photos = useManyPhotos(doc, sheets || !on ? null : filter, trash, version), inside = useInPile(doc, pile)
  const rest = useMemo(() => {
    if (!on) return []
    // recipes have entries of their own above the files
    const list = filteredMedia(doc, filter, sheets ? notes(trash) : documents(trash).filter((m) => !isNote(m) && !(whole && guideOf(m)?.kind === 'recipe')))
    return pile && !sheets ? list.filter((m) => inside?.has(m.id)) : list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, sheets, pile, inside, whole, on])
  const all = useMemo(() => (sheets || !on ? rest : withPhotos(photos.list, rest)), [sheets, on, rest, photos.list])
  const videos = useVideos(!sheets && on)
  const fileKind = useCallback((m: Shown): DocKind => ('mime' in m ? docKind(m as Media) : videos?.has(m.id) ? 'video' : 'image'), [videos])
  const list = useMemo(() => (hidden.length && !sheets ? all.filter((m) => !hidden.includes(fileKind(m))) : all), [all, hidden, sheets, fileKind])
  const counts = useMemo(() => {
    const n = new Map<DocKind, number>()
    for (const m of all) n.set(fileKind(m), (n.get(fileKind(m)) ?? 0) + 1)
    return n
  }, [all, fileKind])
  return { all, list, counts, fileKind, inside, loading: photos.busy }
}
