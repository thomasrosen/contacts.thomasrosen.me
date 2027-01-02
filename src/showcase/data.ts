import { labelId, MODELS } from '@/model/mediaLabels'
import { AREA_COLORS, createArea, setMember } from '@/model/areas/list'
import { MAIN } from '@/model/areas/scope'
import { USUAL } from '@/api/permissions'
import { createApiKey } from '@/model/apiKeysEdit'
import { partsOf } from '@/model/address'
import { saveGeo } from '@/model/geoCache'
import { GEO_VERSION, targetsOf } from '@/model/geoData'
import { runMigrations } from '@/model/migrations'
import { createEvent, addToEvent } from '@/model/events'
import { setMark } from '@/model/mark'
import { createFact } from '@/model/facts'
import { topicFor } from '@/model/topics'
import { parseCsvInfo } from './table'
import type { Media, MediaProps } from '@/model/media'
import { nameOf } from '@/components/facts/marks'
import { meant } from '@/model/mentions'
import { nameMentions } from '@/model/writtenText'
import { loadMedia, onMediaMessage } from '@/model/mediaStore'
import { addComment } from '@/model/comments'
import { noteDocument } from '@/model/notes'
import { addText, setMediaText } from '@/model/mediaText'
import { addLink, addPhoto, addProp, addThingToArea, addToArea, createCategory, createSocialService, createThing, getThing, propsOf, setCore, setDate, setDetail, setVal } from '@/model/ops'
import { addOrgCategory, createOrgCategory, createPlace } from '@/model/places'
import { sum, type Booking, type Item } from '@/model/booking'
import { placeSeller } from '@/model/seller'
import { assignTask, createTask, setTaskDate, setTaskDone, type NewTask } from '@/model/tasks'
import { getRoots, KIND } from '@/model/schema'
import { addSource } from '@/model/sources'
import { getSync } from '@/model/sync'
import { TIMED } from '../model/spoken'
import { transcriptParts } from '../model/transcript'
import { CODE, COOKIES, LETTER, RECIPE, TABLE, TALK, TEA, TEXT } from './files'

/*
 * The address book of the examples: a family, their friends, an observatory. All of it is invented,
 * and it is made anew in memory each time the page is opened. Dates lie around today where it
 * matters, so nothing looks old.
 */

/** the password of the examples: there is none */
export const KEY = 'beispiel'
/** whoever looks at the examples */
export const ME = 'mira'

const DAY = 86_400_000
const now = Date.now()
const day = (by: number) => {
  const d = new Date(now + by * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function make() {
  const sync = getSync(KEY)
  const { doc, local } = sync
  await local.whenSynced
  await runMigrations(doc)

  const add = (id: string, key: string, value: string, label?: string, extra?: Record<string, string>) => addProp(doc, ME, getThing(doc, id)!, key, { value, label, extra })
  const person = (id: string, name: string, birthday?: string, photo = false) => {
    const [given, ...family] = name.split(' ')
    createThing(doc, ME, KIND.person, [{ key: 'givenName', value: given }, { key: 'familyName', value: family.join(' ') }], id)
    if (birthday) add(id, 'date', birthday, 'Geburtstag')
    if (photo) addPhoto(doc, ME, getThing(doc, id)!, `photo-${id}`)
  }
  const org = (id: string, name: string, category: string, photo = false) => {
    createThing(doc, ME, KIND.org, [{ key: 'name', value: name }], id)
    if (category) addOrgCategory(doc, ME, getThing(doc, id)!, `org-category-${category}`)
    if (photo) addPhoto(doc, ME, getThing(doc, id)!, `photo-${id}`)
  }
  const link = (a: string, b: string, category: string, details: { role?: string; start?: string; end?: string } = {}, dir: 'ab' | 'both' = 'ab') => {
    const id = addLink(doc, ME, a, b, category, dir)
    for (const key of ['role', 'start', 'end'] as const) if (details[key]) setDetail(doc, ME, getThing(doc, id)!, key, details[key])
    return id
  }
  const street = (street: string, houseNumber: string, postalCode: string, locality: string, lat: number, lon: number) => ({ street, houseNumber, postalCode, locality, country: 'DE', lat: String(lat), lon: String(lon) })
  const HOME = street('Sternstraße', '12', '50667', 'Köln', 50.9402, 6.9561)
  const WATCH = street('Am Hügel', '1', '51429', 'Bergisch Gladbach', 50.9621, 7.1602)

  // ---- people
  person('mira', 'Mira Sommer', '1988-04-12', true)
  person('jonas', 'Jonas Sommer', '1986-11-03', true)
  person('lea', 'Lea Sommer', '2014-06-21')
  person('emil', 'Emil Sommer', '2018-02-09', true)
  person('ruth', 'Ruth Winter', '1957-08-30', true)
  person('karl', 'Karl Winter', '1955-01-17')
  person('nora', 'Nora Winter', '1991-12-28')
  person('amir', 'Amir Haddad', '1987-09-05', true)
  person('sofia', 'Sofia Lindqvist', day(3).replace(/^\d+/, '1990'), true)
  person('ben', 'Ben Okafor', '1985')
  person('yuki', 'Yuki Tanaka', '1993-03-14')
  person('clara', 'Clara Berg')

  const couple = createCategory(doc, ME, { label: 'ist zusammen mit', labelPast: 'war zusammen mit', type: 'couple', color: '#db2777', fromKinds: ['person'], toKinds: ['person'] })
  const friends = createCategory(doc, ME, { label: 'ist befreundet mit', labelPast: 'war befreundet mit', color: '#7c3aed', fromKinds: ['person'], toKinds: ['person'] })
  link('mira', 'jonas', couple, { start: '2009-05-16' }, 'both')
  link('ruth', 'karl', couple, { start: '1982' }, 'both')
  for (const child of ['lea', 'emil']) for (const parent of ['mira', 'jonas']) link(parent, child, 'parent')
  for (const child of ['mira', 'nora']) for (const parent of ['ruth', 'karl']) link(parent, child, 'parent')
  link('lea', 'emil', 'sibling', {}, 'both')
  link('mira', 'amir', friends, { start: '2012' }, 'both')
  link('mira', 'sofia', friends, { start: '2016-09' }, 'both')
  link('amir', 'ben', friends, {}, 'both')
  link('sofia', 'yuki', 'knows', {}, 'both')
  link('nora', 'clara', 'knows', { start: '2020', end: '2024' }, 'both')
  setCore(doc, 'mira', true)
  setCore(doc, 'jonas', true)

  setVal(doc, ME, getThing(doc, 'mira')!, 'nickname', 'Mimi')
  add('mira', 'tel', '+49 221 5550123', 'Mobil')
  add('mira', 'tel', '+49 40 5550188', 'Privat', { start: '2009', end: '2015-02' })
  add('mira', 'email', 'mira@example.org', 'Privat')
  add('mira', 'url', 'https://example.org', 'Blog')
  createSocialService(doc, ME, 'Mastodon', 'https://example.social/@%')
  add('mira', 'social', 'mira_schaut_hoch', 'Mastodon')
  for (const id of ['mira', 'jonas', 'lea', 'emil']) add(id, 'adr', '', 'Lived', { ...HOME, start: '2015-03' })
  add('mira', 'adr', '', 'Born', { locality: 'Hamburg', country: 'DE', lat: '53.5503', lon: '9.9920' })
  add('mira', 'adr', '', 'Lived', { locality: 'Hamburg', country: 'DE', lat: '53.5503', lon: '9.9920', end: '2007-09' })
  add('mira', 'adr', '', 'Lived', { locality: 'Lund', country: 'SE', lat: '55.7047', lon: '13.1910', start: '2007-10', end: '2012-08' })
  add('mira', 'adr', '', 'Lived', { locality: 'Bonn', country: 'DE', lat: '50.7374', lon: '7.0982', start: '2012-09', end: '2015-02' })
  add('mira', 'adr', 'Tycho-Brahe-Planetarium', 'Visited', { locality: 'Kopenhagen', country: 'DK', lat: '55.6761', lon: '12.5683', start: '2019-07' })
  add('mira', 'adr', 'Gamla Stan', 'Visited', { locality: 'Stockholm', country: 'SE', lat: '59.3293', lon: '18.0686', start: '2024-05-02', end: '2024-05-09' })
  add('mira', 'adr', '', 'Visited', { locality: 'Wien', country: 'AT', lat: '48.2082', lon: '16.3738', start: '2018' })
  add('mira', 'adr', 'Observatorium', 'Want to go', { locality: 'Teneriffa', country: 'ES', lat: '28.3000', lon: '-16.5097' })
  add('mira', 'adr', '', 'Want to go', { locality: 'Kyoto', country: 'JP', lat: '35.0116', lon: '135.7681' })
  add('mira', 'adr', 'Sternenpark', 'Bewertet', { locality: 'Schleiden', country: 'DE', lat: '50.5300', lon: '6.4700', comment: 'Dunkelster Himmel weit und breit' })
  add('ruth', 'adr', '', 'Lived', street('Lindenweg', '4', '53111', 'Bonn', 50.7374, 7.0982))
  add('karl', 'adr', '', 'Lived', street('Lindenweg', '4', '53111', 'Bonn', 50.7374, 7.0982))
  add('amir', 'adr', '', 'Lived', street('Hafenallee', '20', '20457', 'Hamburg', 53.5438, 9.9966))
  add('sofia', 'adr', '', 'Lived', { locality: 'Stockholm', country: 'SE', lat: '59.3293', lon: '18.0686' })
  add('yuki', 'adr', '', 'Lived', { locality: 'Kyoto', country: 'JP', lat: '35.0116', lon: '135.7681' })
  add('mira', 'lang', 'de', undefined, { level: 'native' })
  add('mira', 'lang', 'sv', undefined, { level: 'A2', start: '2019-10' })
  add('mira', 'lang', 'sv', undefined, { level: 'B1', start: '2022-06' })
  add('jonas', 'lang', 'de', undefined, { level: 'native' })
  add('sofia', 'lang', 'sv', undefined, { level: 'native' })
  addProp(doc, ME, getThing(doc, 'mira')!, 'note', { text: true, value: 'Baut gerade ein **Teleskop** aus alten Linsen.\n\nMag Tee lieber als Kaffee.' })

  // ---- organisations
  for (const [category, color] of [['cafes', '#ff1f7a'], ['museum', '#b9772e'], ['sightseeing', '#b9772e'], ['parks', '#00c853'], ['restaurant', '#ff8a00']]) setMark(doc, ME, getThing(doc, `org-category-${category}`)!, { color })
  org('sternwarte', 'Sternwarte Bergheim', 'museum', true)
  org('technik', 'Technik', '')
  org('fuehrungen', 'Führungen', '')
  org('sternfreunde', 'Sternfreunde Bergheim', '')
  org('cafe', 'Café Andromeda', 'cafes')
  org('verlag', 'Kometen-Verlag', '')
  for (const id of ['technik', 'fuehrungen']) {
    setVal(doc, ME, getThing(doc, id)!, 'orgKind', 'department')
    link(id, 'sternwarte', 'part-of')
  }
  setVal(doc, ME, getThing(doc, 'sternfreunde')!, 'legalForm', 'e. V.')
  add('sternwarte', 'date', '1974', 'Gegründet')
  add('sternwarte', 'adr', '', 'Hauptgebäude', WATCH)
  add('sternwarte', 'url', 'https://example.org/sternwarte', 'Webseite')
  add('cafe', 'adr', '', 'Filiale', street('Ringstraße', '31', '50674', 'Köln', 50.9345, 6.9390))
  link('mira', 'fuehrungen', 'works-at', { role: 'Leitung', start: '2017-08' })
  link('ben', 'technik', 'works-at', { role: 'Ingenieurin', start: '2019' })
  link('yuki', 'technik', 'works-at', { start: '2023-02' })
  link('jonas', 'verlag', 'works-at', { role: 'Lektor', start: '2013' })
  link('jonas', 'cafe', 'worked-at', { start: '2007', end: '2010' })
  link('mira', 'verlag', 'worked-at', { role: 'Volontariat', start: '2012-10', end: '2014' })
  for (const id of ['mira', 'amir', 'karl']) link(id, 'sternfreunde', 'member-of', { ...(id === 'mira' && { role: 'Vorsitz' }), start: '2014' })

  // ---- places
  const hill = createPlace(doc, ME, { name: 'Aussichtspunkt', parts: { street: 'Höhenweg', postalCode: '51429', locality: 'Bergisch Gladbach', region: 'Nordrhein-Westfalen', country: 'DE' }, geo: [7.1688, 50.9655] })
  addOrgCategory(doc, ME, getThing(doc, hill)!, 'org-category-sightseeing')
  createPlace(doc, ME, { name: 'Bootssteg', geo: [6.9712, 50.9289] })

  // ---- events
  const event = (id: string, title: string, start: string, end: string, hosts: string[], guests: string[], where?: Record<string, string>) => {
    const made = createEvent(doc, ME, undefined, { start, end }), t = getThing(doc, made)!
    setVal(doc, ME, t, 'title', title)
    for (const h of hosts) addToEvent(doc, ME, t, 'host', h)
    for (const g of guests) addToEvent(doc, ME, t, 'guest', g)
    if (where) addProp(doc, ME, t, 'adr', { extra: where })
    ids[id] = made
    return t
  }
  const ids: Record<string, string> = { hill }
  event('night', 'Nacht der Galaxien', `${day(2)}T20:00`, 'T01:00', ['mira', 'sternwarte'], ['jonas', 'amir', 'sofia', 'ben', 'yuki'], WATCH)
  const tour = event('tour', 'Führung durch die Kuppel', `${day(2)}T20:30`, 'T21:15', ['mira'], ['amir', 'sofia'])
  const talk = event('talk', 'Vortrag: Was leuchtet da?', `${day(2)}T21:30`, 'T22:30', ['ben'], [])
  const craft = event('craft', 'Sternbilder basteln', `${day(2)}T20:30`, 'T21:30', [], ['yuki'])
  addProp(doc, ME, craft, 'adr', { value: 'Werkstatt' })
  addProp(doc, ME, tour, 'adr', { value: 'Kuppel' })
  for (const t of [tour, talk, craft]) setVal(doc, ME, t, 'partOf', ids.night)
  // one after the other, and more at once than fits side by side
  const parts = (main: string, by: number, list: [string, string, string, string?, string?][]) => list.forEach(([title, start, end, place, who]) => {
    const t = event(title, title, start ? `${day(by)}T${start}` : day(by), end && `T${end}`, [], who ? [who] : [])
    if (place) addProp(doc, ME, t, 'adr', { value: place })
    setVal(doc, ME, t, 'partOf', ids[main])
  })
  event('open', 'Tag der offenen Sternwarte', `${day(16)}T10:00`, 'T18:00', ['sternwarte'], [], WATCH)
  parts('open', 16, [['Begrüßung', '10:00', '10:30', undefined, 'mira'], ['Rundgang', '10:30', '12:00', 'Kuppel', 'ben'], ['Mittagessen', '12:30', '13:30'], ['Sonne beobachten', '14:00', '15:30', 'Terrasse', 'amir'], ['Abschluss', '17:00', '18:00']])
  event('fest', 'Sternenfest', `${day(23)}T14:00`, 'T23:00', ['sternfreunde'], [], WATCH)
  parts('fest', 23, [['Einlass', '14:00', '15:00'], ['Eröffnung', '15:00', '15:30', undefined, 'mira'], ['Teleskope ausprobieren', '15:30', '17:30', 'Terrasse', 'amir'], ['Raketen bauen', '15:30', '16:30', 'Werkstatt', 'yuki'], ['Linsen schleifen', '16:45', '18:00', 'Werkstatt', 'ben'], ['Kinderkino', '15:45', '17:15', 'Saal'], ['Musik', '17:30', '19:00', 'Saal'], ['Führung', '16:00', '16:45', 'Kuppel', 'sofia'], ['Zweite Führung', '17:00', '17:45', 'Kuppel', 'sofia'], ['Abendessen', '19:00', '20:30'], ['Sterne schauen', '21:00', '23:00', 'Terrasse']])
  // over several days, and when it begins isn't known of all of them
  event('weekend', 'Sternenwochenende', `${day(30)}T16:00`, `${day(32)}T17:00`, ['sternfreunde'], [], WATCH)
  parts('weekend', 30, [['Lagerfeuer', '', '', 'Terrasse', 'mira']])
  parts('weekend', 31, [['Wanderung', '10:00', '13:00', undefined, 'jonas'], ['Spieleabend', '19:00', '22:00', 'Saal']])
  parts('weekend', 32, [['Brunch', '11:00', '13:00'], ['Aufräumen', '15:00', '17:00', undefined, 'ben']])
  addProp(doc, ME, getThing(doc, ids.night)!, 'note', { text: true, value: 'Warm anziehen, die Kuppel ist offen.' })
  event('dinner', 'Abendessen', `${day(0)}T19:00`, 'T22:00', ['jonas'], ['mira', 'ruth', 'karl'], HOME)
  event('breakfast', 'Frühstück im Café Andromeda', `${day(-4)}T09:30`, 'T11:00', [], ['mira', 'nora'], street('Ringstraße', '31', '50674', 'Köln', 50.9345, 6.9390))
  event('meeting', 'Vereinstreffen', `${day(6)}T18:00`, 'T19:30', ['sternfreunde'], ['mira', 'amir', 'karl'], WATCH)
  event('trip', 'Reise nach Stockholm', day(-34), day(-30), [], ['mira', 'jonas', 'lea', 'emil'], { locality: 'Stockholm', country: 'SE', lat: '59.3293', lon: '18.0686' })
  const wedding = event('wedding', 'Hochzeit von Ruth und Karl', '1984-06-02', '', ['ruth', 'karl'], [])
  setDate(doc, ME, wedding, 'end', '1984-06-03')

  // ---- tasks
  const label = (name: string, mark: string) => createOrgCategory(doc, ME, name, mark, ['task'])
  const [BUY, CALL, CLUB] = [label('Besorgen', '🛒'), label('Anrufen', '📞'), label('Verein', '🔭')]
  const task = (title: string, more: NewTask & { note?: string; done?: number; with?: string } = {}) => {
    const id = createTask(doc, ME, { title, ...more })
    if (more.note) addProp(doc, ME, getThing(doc, id)!, 'note', { text: true, value: more.note })
    if (more.with) assignTask(doc, ME, getThing(doc, id)!, more.with)
    if (more.done) setTaskDone(doc, ME, id, true, new Date(now + more.done * DAY).toISOString())
    return id
  }
  ids.task = task('Snacks für die Nacht der Galaxien', { event: ids.night, who: 'mira', with: 'jonas', labels: [BUY, CLUB], due: `${day(2)}T17:00`, note: 'Für etwa **20 Leute**. Etwas Warmes wäre schön:\n\n- Suppe\n- Brot\n- Tee' })
  const soup = task('Suppe kochen', { main: ids.task, who: 'jonas' })
  task('Brot bestellen', { main: ids.task, done: -1 })
  task('Becher einpacken', { main: ids.task })
  setTaskDate(doc, ME, getThing(doc, soup)!, 'due', day(1))
  task('Taschenlampen mit rotem Licht prüfen', { who: 'amir', event: ids.night, labels: [CLUB], due: day(0) })
  task('Leas Schule zurückrufen', { who: 'mira', labels: [CALL], due: day(-1) })
  task('Protokoll verschicken', { who: 'karl', event: ids.meeting, labels: [CLUB], due: day(7) })
  task('Tisch im Café Andromeda reservieren', { labels: [CALL], due: day(4) })
  task('Geschenk für Ruth', { labels: [BUY], due: day(40), dueApprox: '+14d' })
  task('Fotos aus Stockholm sortieren')
  task('Kuppel ölen lassen', { labels: [CLUB, CALL], due: day(75).slice(0, 7) })
  task('Neue Batterien', { labels: [BUY], done: -3 })

  // ---- where all of it is on the map
  const REACH = { country: 3, region: 1, area: 0.05, city: 0.09, street: 0.003, house: 0.0004 }
  for (const thing of getRoots(doc).things.values())
    for (const [, adr] of propsOf(thing, 'adr')) {
      const lat = Number(adr.get('lat')), lon = Number(adr.get('lon'))
      if (lat) for (const { key, kind, label } of targetsOf(partsOf(adr))) void saveGeo({ v: GEO_VERSION, key, kind, name: label, center: [lon, lat], bbox: [lon - REACH[kind], lat - REACH[kind], lon + REACH[kind], lat + REACH[kind]], p: 1, f: [], at: now })
    }

  // ---- facts
  for (const text of ['Mira mag Sternbilder', 'Jonas mag keine Rosinen', 'Emil und Lea mögen Pfannkuchen', 'Amir kennt Ben von der Sternwarte Bergheim', 'Sofia mag Sternbilder']) createFact(doc, ME, { text })
  for (const name of ['Ingwer', 'Kokosmilch', 'Brötchen', 'Kaffee']) topicFor(doc, ME, name)
  const finn = createFact(doc, ME, { text: 'Mira hat ein Kind namens Finn' }), board = { url: 'https://sternfreunde.example/vorstand', text: 'Vorstand der Sternfreunde', words: 'Mira Sommer, Vorsitz' }
  for (const key of ['givenName', 'familyName']) addSource(doc, ME, propsOf(getThing(doc, 'mira'), key)[0][1], board)
  addSource(doc, ME, propsOf(getThing(doc, 'mira'), 'givenName')[0][1], { fact: finn })
  addSource(doc, ME, getThing(doc, ids.trip)!, board)
  const tel = propsOf(getThing(doc, 'mira'), 'tel')[0][1]
  addSource(doc, ME, tel, { url: 'https://sternwarte.example.org/aktuelles/2026/oktober/ansprechpersonen-der-langen-nacht-der-sterne.html', text: 'Nachrichten der Sternwarte und des Fördervereins, KW 42/43, abgerufen am 24. Oktober 2026', words: 'Fragen zur Langen Nacht beantwortet Mira Sommer am Telefon' })
  addSource(doc, ME, tel, { person: 'jonas', text: 'Am Telefon erzählt' })

  // ---- areas: the first one, which everything above is in, and two that are shared with some
  createArea(doc, ME, {}, MAIN)
  setMember(doc, MAIN, 'jonas', 'write')
  createArea(doc, ME, { name: 'Familie', color: AREA_COLORS[1] }, 'familie')
  setMember(doc, 'familie', 'jonas', 'moderate')
  setMember(doc, 'familie', 'lea', 'read')
  createArea(doc, ME, { name: 'Sternfreunde', color: AREA_COLORS[2] }, 'sternfreunde')
  setMember(doc, 'sternfreunde', 'amir', 'write')
  setMember(doc, 'sternfreunde', 'sofia', 'read')
  // Mira is known to the family, too, and the star friends have her number
  addThingToArea(doc, ME, getThing(doc, 'mira')!, 'familie')
  addToArea(doc, ME, getThing(doc, 'mira')!, propsOf(getThing(doc, 'mira'), 'tel')[0][0], 'sternfreunde')

  // what was made a moment ago would open to be filled in
  doc.transact(() => getRoots(doc).things.forEach((t) => t.set('createdAt', now - 400 * DAY)))
  // keys nobody has: only their hashes are kept
  for (const [title, note] of [['Claude auf dem Handy', 'Zum Diktieren'], ['Claude Code', ''], ['Claude für die Sternfreunde', '']]) await createApiKey(doc, ME, { title, note, permissions: USUAL, expiresAt: now + 80 * DAY })

  // ---- the library: one picture for all photos
  let seq = 0
  const entry = (id: string, name: string, mime: string, at: number, props: MediaProps, things: string[], more: Partial<Media> = {}): Media => ({
    id, seq: ++seq, name, mime, size: 2_400_000, hash: id, w: 1200, h: 800, ready: true, preview: 'ok', props, createdAt: at, createdBy: ME, updatedAt: at, updatedBy: ME,
    links: things.map((thing, i) => ({ id: `${id}-${thing}`, thing, ...(getThing(doc, thing)?.get('kind') === KIND.person ? { shape: { t: 'circle' as const, x: 30 + i * 22, y: 48 - i * 6, r: 9 } } : {}) })),
    ...more,
  })
  const SPOTS: [number, number][] = [[50.9621, 7.1602], [50.9655, 7.1688], [50.9402, 6.9561], [59.3293, 18.0686], [59.3251, 18.071], [53.5438, 9.9966]]
  const photos = SPOTS.concat(SPOTS).map(([lat, lon], i) => {
    const back = [1, 1, 4, 31, 32, 60, 1, 9, 4, 33, 33, 61][i]
    return entry(`photo-${i + 1}`, `IMG_${2040 + i}.jpg`, 'image/jpeg', now - back * DAY - i * 60_000, {
      ...(i % 3 === 0 && { title: ['Andromeda über Bergheim', 'Abend in Stockholm', 'Blick aus der Kuppel', 'Über den Dächern'][i / 3] }),
      dates: [{ id: `date-${i}`, value: `${day(-back)}T${21 - (i % 4)}:${10 + i}` }],
      geo: `${lat + i / 9000},${lon + i / 7000}`,
      camera: { make: 'Beispiel', model: i % 4 === 1 ? 'Handy Z2' : 'Kamera X1', lens: '50 mm f/1.8', focal: 50, aperture: 1.8, exposure: '1/60', iso: 800 },
      // one of them is the picture of a map
      ...(i === 6 && { sheet: { points: [{ x: 10, y: 10, at: [7.155, 50.9665] }, { x: 90, y: 10, at: [7.171, 50.9665] }, { x: 90, y: 90, at: [7.171, 50.9598] }, { x: 10, y: 90, at: [7.155, 50.9598] }] } }),
      // new ones, and those of a phone that was only said of one photo whose it is: still asked
      ...(i % 7 === 0 ? { maybeBy: [ME] } : i === 1 ? { madeBy: ['jonas'] } : i % 4 === 1 ? {} : { madeBy: [ME] }),
      colors: [[{ hex: '#1b2447', share: 0.58 }, { hex: '#e8a33d', share: 0.21 }, { hex: '#5b6b8c', share: 0.09 }], [{ hex: '#8c8f94', share: 0.44 }, { hex: '#3f7a4a', share: 0.32 }]][i % 2],
      auto: (i % 2 ? ['outside', 'day', 'city'] : ['outside', 'night']).map((k) => ({ id: labelId(k), by: MODELS.look })),
      faces: [], facesBy: 99, seenBy: 99, sheetBy: 99, paperBy: 99, looksBy: 99,
    }, [['mira', 'jonas', 'sternwarte'], ['sofia'], ['amir', 'mira'], ['lea', 'emil'], ['mira'], []][i % 6])
  })
  const documents = [
    entry('doc-pdf', 'Einladung.pdf', 'application/pdf', now - 5 * DAY, { title: 'Einladung zur Nacht der Galaxien', pages: 1 }, ['mira', 'sternfreunde'], { size: 48_000, preview: 'none', w: undefined, h: undefined }),
    entry('doc-audio', 'Interview.wav', 'audio/wav', now - 12 * DAY, { title: 'Interview mit Karl', seconds: 24, wave: [8, 20, 42, 60, 85, 70, 90, 64, 75, 50, 62, 38, 55, 30, 44, 22, 30, 12], heardBy: 99, heard: { voices: [[2, 38, 62, 24, 30, 12], [36, 70, 14, 46, 8, 40], [118, 10, 60, 14]], noises: [['bells', 4, 30], ['laughter', 165, 185], ['music', 206, 240]] }, speakers: [{ at: 1, who: 'mira' }, { at: 6, who: 'karl' }] }, ['karl'], { size: 192_044, preview: 'none', w: undefined, h: undefined }),
    entry('doc-code', 'teleskop.json', 'application/json', now - 20 * DAY, {}, ['sternwarte'], { size: CODE.length, preview: 'none', w: undefined, h: undefined }),
  ]
  // ---- what was bought over the years, without a picture of the receipt
  const shops = {
    bakery: { name: 'Bäckerei Beispiel', address: 'Musterstraße 5, 12345 Musterstadt', tel: '030 23125011', taxNo: 'DE000000000' },
    market: { name: 'Mustermarkt', address: 'Beispielallee 12, 12345 Musterstadt' },
    cafe: { name: 'Café Andromeda', address: 'Ringstraße 31, 50674 Köln' },
  }
  const bought: [back: number, shop: keyof typeof shops, by: string[], items: [text: string, quantity: number, each: number, unit?: string][]][] = [
    [2, 'bakery', ['mira'], [['Brötchen', 4, 0.49], ['Käsekuchen', 1, 3.29], ['Kaffee', 1, 2.1]]],
    [4, 'cafe', ['mira', 'nora'], [['Kaffee', 2, 3.4], ['Käsekuchen', 2, 4.2]]],
    [9, 'market', ['jonas'], [['Äpfel', 1.24, 2.99, 'kg'], ['Kaffee', 1, 7.49], ['Kürbis', 1, 2.79]]],
    [37, 'bakery', ['jonas'], [['Brötchen', 6, 0.49]]],
    [66, 'market', ['mira'], [['Äpfel', 0.9, 2.79, 'kg'], ['Kerzen', 2, 3.95]]],
    [98, 'cafe', ['mira'], [['Kaffee', 1, 3.2]]],
    [190, 'bakery', ['mira'], [['Brötchen', 5, 0.45], ['Käsekuchen', 1, 3.1]]],
    [420, 'bakery', ['jonas'], [['Brötchen', 4, 0.42]]],
    [455, 'market', ['mira'], [['Äpfel', 1.5, 2.49, 'kg'], ['Kaffee', 1, 6.49]]],
    [800, 'bakery', ['mira'], [['Brötchen', 4, 0.39], ['Kaffee', 1, 1.8]]],
    [1180, 'market', ['jonas'], [['Äpfel', 1.1, 1.99, 'kg'], ['Brötchen', 4, 0.29]]],
    [1560, 'bakery', ['mira'], [['Brötchen', 4, 0.35]]],
  ]
  const receipts = bought.map(([back, shop, from, list], i) => {
    const items = list.map(([text, quantity, each, unit]): Item => ({ text, ...(quantity !== 1 && { quantity }), ...(unit && { unit }), amount: sum([quantity * each]) }))
    const at = placeSeller(doc, ME, shops[shop], { id: `receipt-${i + 1}`, props: {} } as Media)
    const booking: Booking = { shop: shops[shop].name, ...at, amount: sum(items.map((x) => x.amount)), currency: 'EUR', date: `${day(-back)}T${10 + (i % 9)}:${15 + i}`, from, items, ...(!i && { auto: true }) }
    return { id: `receipt-${i + 1}`, name: `Quittung ${day(-back)}.md`, by: ME, text: 'Bon verlegt, aus dem Kopf eingetragen.', props: { booking, bookingBy: 99, labels: ['org-category-purchase'] }, links: [] }
  })
  await loadMedia()
  nameMentions((id) => nameOf(doc, meant(doc, id) || id))
  onMediaMessage(JSON.stringify({ media: [...photos, ...documents] }))
  await setMediaText('doc-pdf', { by: 'beispiel', parts: LETTER.filter(Boolean).map((text, i) => ({ text, page: 1, at: [10, 8 + i * 4, 60, 3] })) })
  for (const r of receipts) await addText(r)
  await addText({ id: 'doc-table', name: 'Beobachtungen.csv', mime: 'text/csv', by: ME, text: TABLE, props: { table: parseCsvInfo() }, links: [{ id: 'on-table', thing: 'sternwarte' }] })
  await addText({ id: 'doc-text', name: 'Packliste.md', by: ME, text: TEXT, links: [{ id: 'on-text', thing: ids.trip }] })
  await addText({ id: 'doc-recipe', name: 'Kürbissuppe.md', by: ME, text: RECIPE, props: { labels: ['org-category-recipe'] }, links: [{ id: 'on-recipe', thing: 'karl' }] })
  await addText({ id: 'doc-cookies', name: 'Mondkekse.md', by: ME, text: COOKIES, props: { labels: ['org-category-recipe'] }, links: [] })
  await addText({ id: 'doc-tea', name: 'Tee.md', by: 'jonas', text: TEA, props: { labels: ['org-category-recipe'] }, links: [] })
  await addText({ id: 'doc-transcript', name: 'Transkript.md', by: ME, text: TALK, props: { transcriptOf: 'doc-audio' }, links: [{ id: 'on-transcript', thing: 'karl' }] })
  await setMediaText('doc-transcript', { by: TIMED, parts: transcriptParts(TALK).flatMap(({ text, start }) => (start === undefined ? [] : [{ text, start, words: text.split(' ').map((_, i) => i * 28) }])) })
  await addComment('mira', { on: 'doc-audio', start: 7 }, 'Das würde ich gern einmal sehen.', 'comment-1')
  await addComment('jonas', { on: 'doc-audio', start: 16.5 }, 'Hier lacht er **sehr** laut.', 'comment-2')
  await addComment('jonas', { on: 'doc-text', mark: 'decke1' }, 'Die rote liegt im Auto.', 'comment-3')
  await addComment('jonas', { on: 'photo-1' }, 'Belichtet mit dem kleinen Teleskop.', 'comment-6')
  await addComment('mira', { on: 'photo-1', x: 62, y: 38 }, 'Das ist der helle Kern.', 'comment-4')
  await addComment('mira', { on: 'doc-pdf', page: 1, x: 58, y: 16 }, 'Beginnt schon um halb acht.', 'comment-5')
  for (const [t, id] of [['mira', 'mira'], ['jonas', ids.night]]) {
    const [note, p] = propsOf(getThing(doc, id), 'note')[0]
    await noteDocument(t, getThing(doc, id)!, note, p)
  }
  await addComment('jonas', { on: 'mira', prop: propsOf(getThing(doc, 'mira'), 'givenName')[0][0] }, 'Eigentlich Miranda, so nennt sie aber niemand.', 'comment-7')
  await addText({ id: 'note-free', name: 'Notiz.md', by: ME, text: '# Sommerfest\n\n**Ideen:**\n\n- Lichterketten\n- Limonade\n- großer Tisch im Hof\n\n@{jonas} fragt @{lea|unsere Große} wegen der Musik.\n\n> Letztes Jahr war es *zu leise*.\n\nhttps://sternfreunde.example\nfest@sternfreunde.example', props: { sticky: true } })
  return { ids, sync }
}
export type Seeded = Awaited<ReturnType<typeof make>>

let made: Promise<Seeded> | undefined
/** The address book, made the first time it is asked for. */
export const seed = () => (made ??= make())
