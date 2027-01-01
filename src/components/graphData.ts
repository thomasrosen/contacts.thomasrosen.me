import type * as Y from 'yjs'
import { categoryWeight, traitAnchors, ALL_TRAITS, graphAnchors } from '@/model/graphAnchors'
import { areasAsked, filteredIds, filteredLinks, type Filter } from '@/model/filter'
import type { CatMode, Grouping, GraphView } from './graphView'
import { areasOf, areasOfName, isShell, kindOf, categoryOf, currentPhoto, dirRelative, initials, displayName, linkEnded, personSubInfo, pairKey, val, type Link } from '@/model/ops'
import { signOf } from '@/model/sign'
import { addressesAt, livePlaces, placeInfo, placeTitle } from '@/model/places'
import { eventOf, eventPeople, liveEvents, mainEventOf, newestFirst, whenText } from '@/model/events'
import { assigneesOf, dueText, eventsOfTask, liveTasks, taskOf } from '@/model/tasks'
import { getRoots, KIND, type Direction } from '@/model/schema'
import { areasOfFile, type Media } from '@/model/media'
import { factsOf, idsIn, liveFacts, mediaIn, topics } from '@/model/facts'
import { tr } from '@/i18n'
import { togetherAnchors } from '@/model/graphTogether'

/** Merge links of one pair per category; direction becomes 'both' if both ways exist. */
function linesFor(cat: (id: string) => ReturnType<typeof categoryOf>, a: string, links: Link[], mode: (cat: string) => CatMode): Line[] {
  const by = new Map<string, Link[]>()
  for (const l of links) by.set(l.category, [...(by.get(l.category) ?? []), l])
  return [...by.entries()].map(([category, ls]) => {
    const c = cat(category)
    const dirs = new Set(ls.map((l) => dirRelative(l, a)))
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    const past = ls.every(linkEnded)
    return { category, color: mode(category) === 'prominent' ? c.color : c.muted, label: (past && c.labelPast) || c.label, dir: c.directed ? dir : null, past }
  })
}
/** One drawn line per category between two nodes (direction relative to a → b). */
/** dir null: an undirected category (no arrows); past: every connection of it here has ended (dashed) */
type Line = { category: string; color: string; label: string; dir: Direction | null; past: boolean }
type Pair = { a: string; b: string; links: Link[]; /** a file and somebody on it, an event and who takes part, a place and who is there: no connection of the address book */ file?: boolean }
/** From a photo or file to who is on it: thin and grey, no word. */
const FILE_LINE: Line = { category: '', color: '#94a3b8', label: '', dir: null, past: false }

/** What an event, a fact and a thing are shown with. */
const EVENT = ':event', TASK = ':check_circle', FACT = ':chat', TOPIC = ':lightbulb'
/** What stands in the graph beside people and organisations, and is no file. */
export type Side = 'event' | 'task' | 'place' | 'fact' | 'topic'
/** So much of a fact stands below its sign. */
const FACT_WORDS = 42
const short = (text: string) => (text.length > FACT_WORDS ? text.slice(0, FACT_WORDS - 1).trimEnd() + '…' : text)
/** How much a file pulls at who is on it: less than any connection. */
const FILE_WEIGHT = 0.4
/** How many events, places, facts and things stand in the graph at most, each: the newest events and facts, the places with the most at them, the things named most. */
export const SIDE_MAX = 300
/** What a file is called: its title, else the name of the file. */
const fileTitle = (m: Media) => m.props.title?.trim() || (m.props.noteOf || m.props.sticky ? tr('common.note') : m.name)

/** What is shown: who, their connections, and what the layout needs to know about them. */
export function graphData(doc: Y.Doc, filter: Filter, gv: GraphView, /** the areas of whoever looks, if they get frames */ mine: string[] = [], /** photos and files to show, too */ files: Media[] = [], more: { /** whom and what a text names (files with `media:`), as the device knows it */ named?: (file: string) => string[]; /** every photo and file the device knows: who is on them together stands closer */ media?: Media[] } = {}) {
  const { things, core } = getRoots(doc)
  // frames of areas: who stands in which, and nobody who is only in areas that are switched off
  // the search asks for areas: only these have frames, and who has anything in them stands there
  const asked = mine.length ? areasAsked(doc, filter).filter((a) => mine.includes(a)) : []
  const shown = asked.length ? asked : mine.filter((a) => !(gv.areasOff ?? []).includes(a)), areas = new Map<string, string[]>()
  const nodeIds = filteredIds(doc, filter, { graph: true }).filter((id) => {
    if (!mine.length) return true
    const t = things.get(id)!, all = areasOfName(t), byName = all.filter((a) => shown.includes(a))
    const there = byName.length || !asked.length ? byName : areasOf(t).filter((a) => shown.includes(a))
    areas.set(id, there)
    return there.length > 0 || !all.some((a) => mine.includes(a))
  })
  const visible = new Set(nodeIds), people = new Set(nodeIds)
  // somebody whoever looks has nothing of, at the end of a connection they do have: an empty circle outside of the frames
  const searching = !!filter.query.trim() || filter.tokens.length > 0 || filter.coreOnly
  const links = filteredLinks(doc, filter, !searching), shells = new Set<string>()
  for (const l of links) {
    if ((gv.cats[l.category] ?? 'prominent') === 'hidden') continue
    for (const [id, other] of [[l.from, l.to], [l.to, l.from]]) {
      const t = things.get(id)
      if (visible.has(id) || !people.has(other) || !isShell(t) || !(kindOf(t) === KIND.person || (filter.showOrgs && kindOf(t) === KIND.org))) continue
      shells.add(id)
      visible.add(id)
      nodeIds.push(id)
      if (mine.length) areas.set(id, [])
    }
  }
  const pairs = new Map<string, Pair>()
  for (const l of links) {
    if (!visible.has(l.from) || !visible.has(l.to) || (gv.cats[l.category] ?? 'prominent') === 'hidden') continue
    const key = pairKey(l.from, l.to)
    const [a, b] = key.split('|')
    const p = pairs.get(key) ?? { a, b, links: [] }
    p.links.push(l)
    pairs.set(key, p)
  }
  // events and places, when they are asked for: tied to who takes part, who lives or sits there, and to each other.
  // Without anybody who is shown they stand alone, and only as long as nothing is searched for.
  const sideOf = new Map<string, Side>()
  const tie = (x: string, y: string) => {
    const key = pairKey(x, y), [a, b] = key.split('|')
    if (x !== y && !pairs.has(key)) pairs.set(key, { a, b, links: [], file: true })
  }
  const side = (kind: Side, id: string, to: string[]) => {
    if (visible.has(id) || (!to.length && searching)) return
    const t = things.get(id)!
    if (mine.length) {
      const all = areasOfName(t), there = all.filter((a) => shown.includes(a))
      if (!there.length && all.some((a) => mine.includes(a))) return
      areas.set(id, there)
    }
    sideOf.set(id, kind)
    nodeIds.push(id)
    visible.add(id)
    for (const other of to) tie(id, other)
  }
  if (gv.events) {
    const events = liveEvents(doc).sort(newestFirst).map((e) => ({ e, to: [...new Set((['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role).map((p) => p.id)))].filter((id) => people.has(id)) }))
    for (const { e, to } of events.filter((x) => x.to.length || !searching).slice(0, SIDE_MAX)) side('event', e.id, to)
    // a part of an event hangs at the event it belongs to
    for (const [id, kind] of [...sideOf]) {
      const main = kind === 'event' ? mainEventOf(doc, eventOf(id, things.get(id)!)) : undefined
      if (main && sideOf.has(main.id)) tie(id, main.id)
    }
  }
  if (gv.places) {
    const places = livePlaces(doc).map((p) => ({ p, to: [...new Set(addressesAt(doc, p).map((a) => a.id))].filter((id) => people.has(id) || sideOf.has(id)) }))
    for (const { p, to } of places.filter((x) => x.to.length || !searching).sort((a, b) => b.to.length - a.to.length).slice(0, SIDE_MAX)) side('place', p.id, to)
  }
  // tasks, when they are asked for: at who is responsible, their events and the task they belong to; those done stay away
  if (gv.tasks) {
    const open = liveTasks(doc).filter((x) => !x.done).map((x) => ({ x, to: [...assigneesOf(doc, x.t).map((p) => p.id).filter((id) => people.has(id)), ...eventsOfTask(doc, x.t).map((e) => e.id).filter((id) => sideOf.has(id))] }))
    for (const { x, to } of open.filter((o) => o.to.length || !searching).slice(0, SIDE_MAX)) side('task', x.id, to)
    for (const { x } of open) if (sideOf.has(x.id) && sideOf.has(val(x.t, 'partOf'))) tie(x.id, val(x.t, 'partOf'))
  }
  // things and themes, when they are asked for: the most named first. Each hangs at the facts that name it;
  // where none of these is shown, at whom and what it is named with
  const factOf = new Map(gv.facts || gv.topics ? liveFacts(doc).map((f) => [f.id, f]) : [])
  const about = (id: string) => (factOf.size ? factsOf(doc, id) : [])
  const named_ = new Map<string, string[]>()
  if (gv.topics) {
    const all = topics(doc).map((x) => ({ id: x.id, facts: about(x.id) })).map((x) => ({ ...x, to: [...new Set(x.facts.flatMap(idsIn))].filter((id) => id !== x.id && visible.has(id)) }))
    for (const x of all.filter((x) => x.to.length || !searching).slice(0, SIDE_MAX)) {
      side('topic', x.id, [])
      if (sideOf.has(x.id)) named_.set(x.id, x.to)
    }
  }
  // facts, when they are asked for: the newest, each tied to everybody and everything it is about or names
  if (gv.facts) {
    const all = [...factOf.values()].map((f) => ({ f, to: [...new Set(idsIn(f))].filter((id) => visible.has(id)) }))
    for (const { f, to } of all.filter((x) => x.to.length || !searching).slice(0, SIDE_MAX)) side('fact', f.id, to)
  }
  for (const [id, to] of named_) if (!about(id).some((f) => sideOf.has(f.id))) for (const other of to) tie(id, other)
  // photos, files and notes: tied to who is on them, to what a note is on and to whom and what their text names.
  // With frames each stands in its areas, also one that belongs to nothing; without frames such a one would have no place
  const fileOf = new Map<string, Media>(), fileTies = new Map<string, string[]>()
  for (const m of files) {
    const to = [...new Set([...m.links.map((l) => l.thing), ...(m.props.noteOf ? [m.props.noteOf] : []), ...(more.named?.(m.id) ?? [])])]
    const shows = to.filter((id) => visible.has(id))
    const there = mine.length ? areasOfFile(m).filter((a) => shown.includes(a)) : []
    if (mine.length ? !there.length : !shows.length) continue
    fileOf.set(m.id, m)
    fileTies.set(m.id, to)
    areas.set(m.id, there)
    nodeIds.push(m.id)
    visible.add(m.id)
  }
  // a file names another file, a fact is about one: both are there only now
  for (const [id, to] of fileTies) for (const x of to) if (visible.has(mediaIn(x) || x)) tie(id, mediaIn(x) || x)
  for (const [id, f] of factOf) if (sideOf.has(id)) for (const x of idsIn(f)) if (fileOf.has(mediaIn(x))) tie(id, mediaIn(x))
  const cats = new Map<string, ReturnType<typeof categoryOf>>()
  const cat = (id: string) => {
    let c = cats.get(id)
    if (!c) cats.set(id, (c = categoryOf(doc, id)))
    return c
  }
  const lineMap = new Map([...pairs.entries()].map(([key, p]) => [key, p.file ? [FILE_LINE] : linesFor(cat, p.a, p.links, (c) => gv.cats[c] ?? 'prominent')]))
  const degree = new Map<string, number>()
  // how well connected somebody is: files do not count
  for (const p of pairs.values()) if (!p.file) for (const id of [p.a, p.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
  // names, hints, initials and photos are computed lazily, only for nodes that get drawn with them
  const lazy = <T>(f: (id: string) => T) => {
    const cache = new Map<string, T>()
    return (id: string) => {
      if (!cache.has(id)) cache.set(id, f(id))
      return cache.get(id)!
    }
  }
  const label = {
    name: lazy((id) => (shells.has(id) ? '' : fileOf.has(id) ? fileTitle(fileOf.get(id)!) : sideOf.get(id) === 'place' ? placeTitle(placeInfo(doc, id)) : sideOf.get(id) === 'fact' ? short(factOf.get(id)!.text) : displayName(things.get(id)))),
    hint: lazy((id) => (shells.has(id) || fileOf.has(id) || (sideOf.has(id) && !['event', 'task'].includes(sideOf.get(id)!)) ? '' : sideOf.get(id) === 'task' ? dueText(taskOf(id, things.get(id)!)) : sideOf.has(id) ? whenText(eventOf(id, things.get(id)!)) : personSubInfo(doc, id, things.get(id), 'short'))),
    mark: lazy((id) => (shells.has(id) || fileOf.has(id) ? '' : sideOf.get(id) === 'event' ? EVENT : sideOf.get(id) === 'task' ? TASK : sideOf.get(id) === 'fact' ? FACT : sideOf.get(id) === 'topic' ? TOPIC : '')),
    /** of a place, and of an organisation that has a category */
    sign: lazy((id) => {
      const place = sideOf.get(id) === 'place'
      if (shells.has(id) || (!place && (fileOf.has(id) || sideOf.has(id)))) return undefined
      const t = things.get(id)
      return place || kindOf(t) === KIND.org ? signOf(doc, id, t) : undefined
    }),
    initials: lazy((id) => (fileOf.has(id) ? '' : initials(things.get(id)))),
    photo: lazy((id) => (fileOf.has(id) ? undefined : currentPhoto(things.get(id)))),
  }
  // layout input: connection weights by category, shared traits (anchors), sizes of the names
  const weightOf = (p: Pair) => (p.file ? FILE_WEIGHT : [...new Set(p.links.map((l) => l.category))].reduce((s, c) => s + categoryWeight(c), 0))
  const mode: Grouping = gv.grouping ?? 'links'
  const off = new Set(gv.traitsOff ?? [])
  // what people went through together pulls them together, too (events, facts, documents, photos), unless that is switched off
  const anchors = [...(mode === 'traits' ? traitAnchors(doc, people, ALL_TRAITS.filter((t) => !off.has(t))) : graphAnchors(doc, people)), ...(gv.together === false ? [] : togetherAnchors(doc, people, more.media ?? files))]
  const signature =
    mode + '|' +
    nodeIds.map((id) => id + (core.has(id) ? '*' : '') + ':' + (fileOf.has(id) ? '' : label.name(id)) + ':' + label.hint(id)).join(',') +
    '|' + [...pairs.entries()].map(([key, p]) => key + ':' + weightOf(p)).join(',') +
    '|' + anchors.map((a) => a.id + ':' + a.members.join(',') + (a.id.startsWith('with:') ? ':' + a.weight.toFixed(1) : '')).join(';') +
    '|' + shown.join(',') + '|' + (mine.length ? nodeIds.map((id) => areas.get(id)!.join('+')).join(',') : '')
  return { nodeIds, visible, pairs, lineMap, degree, signature, label, anchors, weightOf, mode, fileOf, sideOf, frames: mine.length ? { shown, of: nodeIds.map((id) => areas.get(id) ?? []) } : undefined }
}
export type GraphData = ReturnType<typeof graphData>
