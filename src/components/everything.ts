import { tr } from '@/i18n'
import { useCallback, useMemo } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { documents, guideOf, notes } from '@/model/documents'
import type { EventInfo } from '@/model/events'
import { others, type Part, type Topic } from '@/model/everything'
import type { Fact } from '@/model/facts'
import { filteredIds, pileIn, type Sort } from '@/model/filter'
import { docKind, isNote, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useManyPhotos, useVideos, withPhotos, type Shown } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { collator, displayName, kindOf, resolveWho, val } from '@/model/ops'
import type { PlaceInfo } from '@/model/places'
import { getRoots, KIND, type YThing } from '@/model/schema'
import type { TaskInfo } from '@/model/tasks'
import { useInPile } from '@/model/stacked'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { useUi } from '@/state/ui'

/*
 * What the list of the address book and the grid have in common: both show everything there is, by what it is
 * (model/everything.ts), as the search leaves it and without the kinds that are switched off.
 */

/** What each part is called, over its entries and at its switch. */
export const PART_NAMES: Record<Part, string> = { person: tr('common.persons'), org: tr('common.orgs'), place: tr('common.places'), event: tr('common.events'), task: tr('common.tasks'), fact: tr('common.facts'), topic: tr('common.things'), recipe: tr('views.recipes'), note: tr('common.notes'), file: tr('common.files') }

/** One entry: something of the address book, or a file (in the grid also one on a stack). */
export type Entry =
  | { part: 'person' | 'org'; id: string; t: YThing; name: string; letter?: string }
  | { part: 'place'; id: string; place: PlaceInfo }
  | { part: 'event'; id: string; event: EventInfo }
  | { part: 'task'; id: string; task: TaskInfo }
  | { part: 'fact'; id: string; fact: Fact }
  | { part: 'topic'; id: string; topic: Topic }
  | { part: 'recipe' | 'note' | 'file'; id: string }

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

/**
 * Everything besides the files, by what it is, as the search leaves it; people and organisations in the order of the
 * list. `on` false: nothing (a stack of files, the notes); `contacts` false: without people and organisations.
 */
export function useParts(on = true, contacts = true): Map<Part, Entry[]> {
  const { doc, user, filter: asked, view } = useApp(), trash = view === 'trash'
  // what lies on the stack that is open sorts out the view
  const filter = useMemo(() => (pileIn(asked) ? { ...asked, tokens: asked.tokens.filter((t) => t.k !== 'pile') } : asked), [asked])
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts(), counted = useUsageLoaded()
  return useMemo(() => {
    const found = new Map<Part, Entry[]>()
    if (!on) return found
    const things = getRoots(doc).things
    // the list has them already, people and organisations together
    const all = !contacts ? [] : sortItems(doc, filteredIds(doc, filter, { trash }).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) })), filter.sort, resolveWho(doc, user))
    for (const part of ['person', 'org'] as const) found.set(part, all.filter((x) => kindOf(x.t) === KIND[part]).map((x) => ({ part, id: x.id, t: x.t, name: x.name, letter: x.letter })))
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
  }, [doc, user, filter, trash, version, media, texts, on, contacts, counted])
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
