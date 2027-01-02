import { originalsIn } from '../model/copies'
import { addressText, approxKey, facetLabel, partsOf } from '../model/address'
import { eventPeople, mainEventOf, eventOf, subEvents, whenText, eventsOf } from '../model/events'
import { experienceGroups } from '../model/experience'
import { factPlace } from '../model/factPlaces'
import { factSource } from '../model/factText'
import { factsOf, idsIn, isOpen, mediaPage, type Fact } from '../model/facts'
import { ORG_FIELDS, PERSON_FIELDS } from '../model/fields'
import type { MakerGuess } from '../model/makers'
import { areaIds } from '../model/areas/rights'
import { missing, unitPrice, type Booking } from '../model/booking'
import { settled } from '../model/bookingWho'
import { addressWords } from '../model/seller'
import { areasOfFile, askedMakers, docKind, isNote, mediaKind, sortTime, takenAt, type Media } from '../model/media'
import { noisesOf, voicesOf } from '../model/voices'
import { readMark } from '../model/mark'
import { labelsOn } from '../model/mediaLabels'
import { categoryOf, currentPhoto, dateVal, detailOf, dirRelative, displayName, getThing, historyOf, isAuto, isDeleted, isShell, kindOf, linkEnded, linksOf, personSubInfo, propsOf, propValue, resolveWho, sortByPeriod, val, whoName, type Link } from '../model/ops'
import { eventType, isYearly } from '../model/ownHolidays'
import { partTitle, type Part } from '../model/placeLevels'
import { addressesIn, insideOf, keptPlace, liesInOf, partOfThing, spotLiesIn } from '../model/placeParts'
import { addressesAt, categoriesOf, linkedPlace, placeInfo, placeTitle, partsText, formatGeo, whereIs } from '../model/places'
import { getRoots, KIND, type YProp, type YThing } from '../model/schema'
import { sourcesOf } from '../model/sources'
import { assigneesOf, eventsOfTask, mainTaskOf, subTasks, taskOf, tasksOfPerson } from '../model/tasks'
import { topicNames } from '../model/topics'
import { type Area } from './permissions'
import { areaOf, mediaName, sees, type Context } from './run'

/* What the actions answer: plain data, without anything the key may not read. */

const reads = (c: Context, area: Area) => c.may(`${area}.read`)
/** Without what is empty: shorter to read. */
export const filled = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null && v !== false && !(Array.isArray(v) && !v.length))) as Partial<T>
/** What a label is shown with: its symbol, its colour, or an emoji that has no symbol. */
export const looks = ({ mark }: { mark: string }) => filled(readMark(mark))
export const iso = (at: unknown) => (typeof at === 'number' && at ? new Date(at).toISOString() : undefined)
const str = (p: YProp, k: string) => String(p.get(k) ?? '')

/** Names of kinds as the actions know them. */
export const KINDS = ['person', 'org', 'event', 'task', 'place', 'fact', 'topic', 'link'] as const
export const nameOf = (c: Context, id: string): string => {
  const t = getThing(c.doc, id)
  if (!t || !reads(c, areaOf(t))) return ''
  const kind = kindOf(t)
  if (kind === KIND.event) return val(t, 'title')
  if (kind === KIND.place) return placeTitle(placeInfo(c.doc, id, t))
  if (kind === KIND.fact) return val(t, 'text')
  if (kind === KIND.topic) return topicNames(t)[0] ?? ''
  if (kind === KIND.link) return sentence(c, linkAt(id, t))
  return displayName(t)
}
const linkAt = (id: string, t: YThing): Link => ({ id, t, from: val(t, 'from'), to: val(t, 'to'), category: val(t, 'category') || 'knows', dir: (val(t, 'dir') || 'both') as Link['dir'] })

export const ref = (c: Context, id: string) => ({ id, kind: kindOf(getThing(c.doc, id)), name: nameOf(c, id) })
export const refs = (c: Context, ids: Iterable<string>) => [...ids].map((id) => ref(c, id)).filter((r) => r.name)

const sources = (c: Context, y: YThing | YProp) =>
  sourcesOf(y).map(({ id, media, fact, person, url, words, text, at, by }) => filled({ id, media, fact, person: person && refs(c, [resolveWho(c.doc, person)])[0], url, words, text, page: at?.page, second: at?.start, by: whoName(c.doc, by) }))

export function field(c: Context, id: string, p: YProp, history = false) {
  const key = str(p, 'key'), parts = key === 'adr' ? partsOf(p) : {}, place = key === 'adr' ? linkedPlace(c.doc, p) : undefined, at = key === 'adr' ? whereIs(c.doc, p) : undefined
  return filled({
    field: id,
    key,
    label: str(p, 'label'),
    value: propValue(p),
    address: Object.keys(parts).length ? { text: addressText('', parts), ...parts } : undefined,
    place: place && reads(c, 'places') ? place.id : undefined,
    org: str(p, 'org') && reads(c, 'orgs') ? resolveWho(c.doc, p.get('org')) : undefined,
    geo: at?.geo && (at.own || reads(c, 'places')) ? formatGeo(at.geo) : undefined,
    level: str(p, 'level'),
    from: str(p, 'start'),
    to: str(p, 'end'),
    fromApprox: str(p, approxKey('start')),
    toApprox: str(p, approxKey('end')),
    approx: str(p, 'approx'),
    day: str(p, 'day'),
    comment: str(p, 'comment'),
    auto: isAuto(p) || undefined,
    sources: sources(c, p),
    changed: iso(p.get('updatedAt')),
    changedBy: whoName(c.doc, p.get('updatedBy')),
    history: history ? historyOf(p).map((h) => filled({ value: h.value, label: h.label, comment: h.comment, at: iso(h.at), by: h.by && whoName(c.doc, h.by) })) : undefined,
  })
}

/** "Anna Becker ist Mutter von Ben Becker" */
export function sentence(c: Context, l: Link) {
  const cat = categoryOf(c.doc, l.category), [a, b] = l.dir === 'ba' ? [l.to, l.from] : [l.from, l.to]
  return `${nameOf(c, a) || '?'} ${(linkEnded(l) && cat.labelPast) || cat.label} ${nameOf(c, b) || '?'}`
}
export function link(c: Context, l: Link, seenFrom?: string) {
  const other = seenFrom && (l.from === seenFrom ? l.to : l.from), detail = (k: 'role' | 'start' | 'end' | 'note') => detailOf(l.t, k)?.[1]
  return filled({
    id: l.id,
    says: sentence(c, l),
    ...(other ? { with: ref(c, other), direction: dirRelative(l, seenFrom!) === 'ab' ? 'out' : l.dir === 'both' ? 'both' : 'in' } : { from: ref(c, l.from), to: ref(c, l.to), direction: l.dir }),
    category: l.category,
    role: val(l.t, 'role'),
    start: dateVal(l.t, 'start'),
    startApprox: detail('start') && str(detail('start')!, 'approx'),
    end: dateVal(l.t, 'end'),
    endApprox: detail('end') && str(detail('end')!, 'approx'),
    ended: linkEnded(l),
    note: val(l.t, 'note'),
    sources: sources(c, l.t),
  })
}

/** The sentence with the ids of whom it names, if it names somebody and all of them may be seen. */
const sourceOf = (c: Context, f: Fact) => {
  const source = factSource(f)
  return source !== f.text && idsIn(f).every((id) => !getThing(c.doc, id) || refs(c, [id])?.length) ? source : undefined
}
export function fact(c: Context, f: Fact) {
  return filled({
    id: f.id,
    text: f.text,
    source: sourceOf(c, f),
    about: refs(c, f.about),
    names: refs(c, idsIn(f).filter((x) => getThing(c.doc, x) && !f.about.includes(x))),
    places: reads(c, 'places') ? [...new Set(idsIn(f))].flatMap((x) => factPlace(c.doc, x) ?? []).map((p) => ({ id: p.id, name: p.name, address: facetLabel(p.facet, p.parts) })) : undefined,
    media: idsIn(f).flatMap((x) => (x.startsWith(mediaPage('')) ? [x.slice(mediaPage('').length)] : [])),
    words: f.links.filter((l) => l.words).map((l) => filled({ words: l.words, at: l.at, means: l.ids, guess: l.guess, unknown: !l.ids.length })),
    unclear: isOpen(f),
    start: f.start,
    end: f.end,
    writtenBy: whoName(c.doc, f.by),
    written: iso(f.at),
    sources: sources(c, f.t),
  })
}

export function event(c: Context, id: string, t: YThing, full = false) {
  const e = eventOf(id, t), main = mainEventOf(c.doc, e), people = (role: 'host' | 'guest') => (reads(c, 'people') ? eventPeople(c.doc, t, role).flatMap((p) => (nameOf(c, p.id) ? [{ field: p.propId, ...ref(c, p.id) }] : [])) : [])
  return filled({
    id,
    kind: 'event',
    name: val(t, 'title'),
    when: whenText(e),
    start: e.start,
    startApprox: e.startApprox,
    end: e.end,
    endApprox: e.endApprox,
    type: eventType(t),
    yearly: isYearly(t),
    hosts: people('host'),
    guests: people('guest'),
    places: propsOf(t, 'adr').map(([pid, p]) => field(c, pid, p)),
    partOf: main && ref(c, main.id),
    ...(full ? { parts: subEvents(c.doc, id).map((x) => filled({ ...ref(c, x.id), when: whenText(x) })), notes: propsOf(t, 'note').map(([pid, p]) => field(c, pid, p)) } : {}),
  })
}

export function task(c: Context, id: string, t: YThing, full = false) {
  const x = taskOf(id, t), main = mainTaskOf(c.doc, id), steps = subTasks(c.doc, id)
  return filled({
    id,
    kind: 'task',
    name: val(t, 'title'),
    done: !!x.done,
    doneAt: x.done,
    due: x.due,
    dueApprox: x.dueApprox,
    created: x.created,
    createdApprox: x.createdApprox,
    partOf: main && ref(c, main.id),
    responsible: reads(c, 'people') ? assigneesOf(c.doc, t).flatMap((p) => (nameOf(c, p.id) ? [{ field: p.propId, ...ref(c, p.id) }] : [])) : undefined,
    events: eventsOfTask(c.doc, t).map((e) => filled({ field: e.propId, ...ref(c, e.id), when: whenText(e) })),
    labels: categoriesOf(c.doc, t).map((l) => filled({ field: l.propId, id: l.id, name: l.label, ...looks(l) })),
    subtasks: full ? steps.map((s) => filled({ ...ref(c, s.id), done: !!s.done, due: s.due })) : undefined,
    openSubtasks: full ? undefined : steps.filter((s) => !s.done).length || undefined,
    notes: full ? propsOf(t, 'note').map(([pid, p]) => field(c, pid, p)) : undefined,
  })
}

/** Who speaks when in a recording or video, and what else is to be heard, in seconds. */
function heard(c: Context, m: Media) {
  if (!m.props.heard) return {}
  const voices = voicesOf(m, (id) => resolveWho(c.doc, id)), sounds = noisesOf(m)
  return {
    speakers: voices.map((v) => filled({ speaker: v.n[0] + 1, who: v.who && nameOf(c, v.who) ? ref(c, v.who) : undefined, seconds: Math.round(v.seconds), speaks: v.spans.slice(0, 200).map((s) => [s.from, s.to]) })),
    sounds: sounds.length ? sounds.slice(0, 200).map((n) => ({ sound: n.kind, from: n.from, to: n.to })) : undefined,
  }
}
/** What was spent, by the receipt; what is not said in so many words is worked out from the address book (bookingWho.ts). */
export function booking(c: Context, b: Booking) {
  const { from, to, at: _, items, auto, ...rest } = b, left = missing(b), seen = to && ref(c, to).name
  return filled({
    ...rest,
    from: from && refs(c, from),
    to: seen ? ref(c, to) : undefined,
    address: (seen && addressWords(c.doc, b)) || undefined,
    items: items?.map((i) => filled({ ...i, thing: i.thing && ref(c, i.thing).name ? ref(c, i.thing) : undefined, each: i.quantity ? Math.round(unitPrice(i).price * 1000) / 1000 : undefined })),
    notInItems: left || undefined,
    auto,
  })
}
/** `guess`: who probably made it, as far as somebody worked it out (makers.ts). */
export function medium(c: Context, m: Media, full = false, guess?: MakerGuess) {
  const onIt = (id: string) => (getThing(c.doc, resolveWho(c.doc, id)) ? resolveWho(c.doc, id) : id)
  return filled({
    id: m.id,
    kind: mediaKind(m) === 'file' ? docKind(m) : mediaKind(m),
    name: mediaName(m),
    file: m.name,
    type: m.mime,
    bytes: m.size,
    arrived: m.ready ? undefined : 'not yet',
    // on a disk at home, not in the cloud
    original: m.away ? (m.homes?.length ? 'only in an archive at home' : 'not found anywhere right now') : m.homes?.length ? 'in the cloud and in an archive at home' : undefined,
    originals: originalsIn(m).length > 1 ? originalsIn(m).map((o) => filled({ original: o.id || 'first', name: o.name, added: iso(o.at) })) : undefined,
    dates: m.props.dates?.map((d) => filled({ date: d.id, label: d.label, value: d.value, approx: d.approx })),
    taken: takenAt(m) || iso(sortTime(m)),
    shows: m.links.flatMap((l) => {
      const r = ref(c, onIt(l.thing))
      return r.name ? [filled({ link: l.id, ...r, spot: full ? l.shape : undefined, as: l.as })] : []
    }),
    madeBy: refs(c, m.props.madeBy ?? []),
    maybeMadeBy: refs(c, guess?.by ?? askedMakers(m)),
    maybeBecause: guess && guess.why !== 'added' ? { of: guess.why, percent: Math.round(guess.sure * 100), camera: guess.cam || undefined } : undefined,
    labels: labelsOn(c.doc, m).map((l) => ({ id: l.id, name: l.label, by: l.by || 'hand' })),
    ai: m.props.madeWith,
    transcriptOf: m.props.transcriptOf,
    noteOn: m.props.noteOf && ref(c, m.props.noteOf),
    isNote: isNote(m) || undefined,
    geo: m.props.geo,
    trashed: iso(m.deletedAt),
    // only those whoever asks is in
    areas: full ? areasOfFile(m).filter((a) => areaIds(c.doc).includes(a)) : undefined,
    ...(full ? { width: m.w, height: m.h, camera: m.props.camera, turned: m.props.edits?.turn, colors: m.props.colors, pages: m.props.pages, seconds: m.props.seconds ?? m.props.video?.seconds, table: docKind(m) === 'table' && m.props.table ? { columns: m.props.table.columns, rows: m.props.table.rows, sample: m.props.table.sample } : undefined, ...heard(c, m), booking: m.props.booking && booking(c, settled(c.doc, [{ m, b: m.props.booking, date: '' }])[0].b), sheet: reads(c, 'maps') ? m.props.sheet : undefined, paper: m.props.paper && { corners: m.props.paper.corners.map(([x, y]) => ({ x, y })), ratio: m.props.paper.ratio }, paperPhotos: m.props.piece?.all, facts: reads(c, 'facts') ? factsOf(c.doc, mediaPage(m.id)).map((f) => fact(c, f)) : undefined } : {}),
  })
}
export const mediaFor = async (c: Context, id: string) => (await c.library.all()).filter((m) => !m.deletedAt && !m.purged && sees(c, m) && m.links.some((l) => resolveWho(c.doc, l.thing) === id))

/** Everything about one person, organisation, event, place, fact, thing or connection. */
export async function everything(c: Context, id: string, t: YThing) {
  const { doc } = c, kind = kindOf(t), stamp = { created: iso(t.get('createdAt')), createdBy: whoName(doc, t.get('createdBy')), changed: iso(t.get('updatedAt')), changedBy: whoName(doc, t.get('updatedBy')), trashed: isDeleted(t) && !isShell(t) }
  const facts = () => (reads(c, 'facts') ? factsOf(doc, id).map((f) => fact(c, f)) : undefined)
  if (kind === KIND.link) return { ...link(c, linkAt(id, t)), ...stamp }
  if (kind === KIND.event) return { ...event(c, id, t, true), sources: sources(c, t), facts: facts(), media: (await mediaFor(c, id)).map((m) => medium(c, m)), ...stamp }
  if (kind === KIND.task) return { ...task(c, id, t, true), sources: sources(c, t), facts: facts(), media: (await mediaFor(c, id)).map((m) => medium(c, m)), madeAt: stamp.created, ...stamp, created: taskOf(id, t).created }
  if (kind === KIND.place) {
    const p = placeInfo(doc, id, t), part = partOfThing(doc, id)
    // a street, town or country nothing is kept about has no id: create_place with its level and address makes it
    const of = (x: Part) => filled({ id: keptPlace(doc, x)?.id, level: x.facet, name: partTitle(x), address: x.parts })
    return filled({
      id,
      kind,
      name: placeTitle(p),
      level: part?.facet,
      address: partsText(p.parts),
      parts: p.parts,
      geo: p.geo && formatGeo(p.geo),
      rough: p.rough,
      labels: categoriesOf(doc, t).map((x) => filled({ field: x.propId, id: x.id, name: x.label, ...looks(x), from: x.start, to: x.end })),
      liesIn: (part ? liesInOf(doc, part) : spotLiesIn(doc, p.parts)).map(of),
      inside: part ? insideOf(doc, part).map((x) => filled({ ...(x.part ? of(x.part) : { id: x.place?.id }), name: x.title, addresses: x.n })) : undefined,
      notes: propsOf(t, 'note').map(([pid, x]) => field(c, pid, x)),
      // a town or country can hold very many
      here: (part && part.facet !== 'streetAddress' ? addressesIn(doc, part).slice(0, 200) : addressesAt(doc, p)).flatMap((a) => (nameOf(c, a.id) && reads(c, 'fields') ? [filled({ ...ref(c, a.id), field: a.propId, label: str(a.prop, 'label') })] : [])),
      facts: facts(),
      media: (await mediaFor(c, id)).map((m) => medium(c, m)),
      ...stamp,
    })
  }
  if (kind !== KIND.person && kind !== KIND.org) return filled({ id, kind, name: nameOf(c, id), names: kind === KIND.topic ? topicNames(t) : undefined, fields: propsOf(t).filter(([, p]) => !['mention', 'about', 'relation', 'tag', 'dismissed'].includes(str(p, 'key'))).map(([pid, p]) => field(c, pid, p)), facts: kind === KIND.topic ? facts() : undefined, sources: sources(c, t), ...stamp })
  const known = kind === KIND.org ? ORG_FIELDS : PERSON_FIELDS
  return filled({
    id,
    kind,
    name: displayName(t),
    about: reads(c, 'fields') && reads(c, 'links') ? personSubInfo(doc, id, t) : undefined,
    core: getRoots(doc).core.has(id),
    portrait: reads(c, 'portraits') ? currentPhoto(t) : undefined,
    fields: reads(c, 'fields') ? propsOf(t).filter(([, p]) => str(p, 'key') in known).map(([pid, p]) => field(c, pid, p)) : undefined,
    labels: reads(c, 'fields') ? categoriesOf(doc, t).map((x) => filled({ field: x.propId, id: x.id, name: x.label, ...looks(x), from: x.start, to: x.end })) : undefined,
    connections: reads(c, 'links') ? sortByPeriod(linksOf(doc, id, true)).filter((l) => nameOf(c, l.from === id ? l.to : l.from)).map((l) => link(c, l, id)) : undefined,
    experience: kind === KIND.person && reads(c, 'links') && reads(c, 'orgs') ? experienceGroups(doc, id).map((g) => ({ org: ref(c, g.org), entries: g.entries.map((e) => link(c, e.l, id)) })) : undefined,
    events: reads(c, 'events') ? eventsOf(doc, id).map(({ event: e, roles }) => filled({ id: e.id, name: val(e.t, 'title'), when: whenText(e), roles })) : undefined,
    tasks: reads(c, 'events') ? tasksOfPerson(doc, id).filter((x) => !x.done).map((x) => filled({ ...ref(c, x.id), due: x.due })) : undefined,
    facts: facts(),
    media: (await mediaFor(c, id)).map((m) => medium(c, m)),
    sources: sources(c, t),
    ...stamp,
  })
}

