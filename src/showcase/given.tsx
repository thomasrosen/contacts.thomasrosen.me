import { USUAL } from '@/api/permissions'
import { Bell, HardDrive, Heart, MapPin, Star } from '@/components/icons'
import type { ServerRow } from '@/components/ServerList'
import { ThingAvatar } from '@/components/ThingAvatar'
import { helpOf } from '@/help'
import { MAIN } from '@/model/areas/scope'
import { liveFacts } from '@/model/facts'
import { PERSON_FIELDS } from '@/model/fields'
import { eventOf, subEvents } from '@/model/events'
import { programOf } from '@/model/program'
import { targetOf } from '@/model/geoData'
import { journeyOf } from '@/model/journey'
import { sheetsOf } from '@/model/journeySheets'
import { noisesOf, voicesOf } from '@/model/voices'
import { mediaOf, mediaWith } from '@/model/mediaStore'
import { bookingsIn, prices } from '@/model/booking'
import { settled } from '@/model/bookingWho'
import { commentsOn } from '@/model/comments'
import { tiesOf } from '@/model/closest'
import { guideOf } from '@/model/documents'
import { addressMatches } from '@/model/addressSearch'
import { partsOf } from '@/model/address'
import { categoriesOf } from '@/model/places'
import { draftOf } from '@/components/Categories'
import { getThing, linksBetween, liveCategories, liveLinks, nicknamesOf, propsOf } from '@/model/ops'
import { holidaysOf } from '@/model/holidays'
import { laid } from '@/model/sheetLaid'
import { specialDays } from '@/model/specialDays'
import { subTasks, taskOf, type TaskInfo } from '@/model/tasks'
import { DEFAULT_TREE_OPTIONS, familiesOf, treeLayout } from '@/model/familyTree'
import { prepareImport } from '@/model/vcardImport'
import type { Unsent } from '@/model/unsentIn'
import picture from './example.webp'
import type { Seeded } from './data'
import type { Props } from './fill'
import { areaInfo } from '@/model/areas/list'
import { tr } from '@/i18n'

/*
 * What fill.tsx can't guess, by "file#Component". null: it is only shown as a part of something else.
 * An example that is put together from several components stands in examples.tsx.
 */

const SERVER: ServerRow = { key: 'computer', own: 'computer', id: 'p3Vn8sD', name: 'Mac', icon: HardDrive, on: true, addresses: ['https://localhost:4748'], version: '1.1.0', seen: Date.UTC(2026, 11, 24, 17), space: { parts: { originals: 88e9, previews: 4e9, data: 41e6 }, free: 910e9 }, limit: { limits: [100e9, 500e9], set: () => {} } }

const on = (s: Seeded, id: string, key: string, n = 0) => {
  const thing = getThing(s.sync.doc, id)!, [propId, prop] = propsOf(thing, key)[n]
  return { thing, thingId: id, propId, prop, def: PERSON_FIELDS[key], removable: true }
}
const address = (s: Seeded) => partsOf(propsOf(getThing(s.sync.doc, 'mira'), 'adr')[0][1])
const TWICE = () => ({ ...mediaOf('photo-1')!, props: { ...mediaOf('photo-1')!.props, copies: [{ id: 'c1', name: 'IMG_1234.jpg', at: Date.UTC(2026, 11, 24, 17), by: 'mira' }] } })
const bookings = (s: Seeded) => settled(s.sync.doc, bookingsIn(Array.from({ length: 12 }, (_, i) => mediaOf(`receipt-${i + 1}`)!)))
const price = (s: Seeded) => prices(bookings(s), (id) => id)[0]
const map = () => laid(mediaOf('photo-7')!)!
const byId = (s: Seeded, id: string) => eventOf(s.ids[id], getThing(s.sync.doc, s.ids[id])!)
const night = (s: Seeded) => byId(s, 'night')
const task = (s: Seeded) => taskOf(s.ids.task, getThing(s.sync.doc, s.ids.task)!)
const link = (s: Seeded, a = 'mira', b = 'jonas') => linksBetween(s.sync.doc, a, b)[0]
const card = 'BEGIN:VCARD\nVERSION:3.0\nN:Sommer;Mira;;;\nFN:Mira Sommer\nTEL;TYPE=CELL:+49 221 5550199\nEMAIL:mira.sommer@example.org\nEND:VCARD\nBEGIN:VCARD\nVERSION:3.0\nN:Falk;Ida;;;\nFN:Ida Falk\nEND:VCARD\n'
const cards = (s: Seeded) => {
  const request = prepareImport(s.sync.doc, card)
  if (typeof request === 'string') throw new Error(request)
  return request
}

const UNSENT: Unsent[] = [
  { id: 'a', title: 'Mira Sommer', kind: 'Person', what: ['Telefon: +49 221 5550123', 'Geburtstag: 12. April 1988'], n: 2 },
  { id: 'b', title: 'Mira Sommer arbeitet bei Sternwarte Bergheim', kind: 'Verbindung', what: ['Neu'], n: 1 },
  { id: 'c', title: 'Andromeda.jpg', kind: 'Datei', what: ['Datei, 2,1 MB'], n: 1 },
]

export const GIVEN: Record<string, ((s: Seeded) => Props) | null> = {
  // ---- small ones
  'ui/button#Button': () => ({ children: 'Speichern' }),
  'ui/badge#Badge': () => ({ children: 'Neu' }),
  'ui/input#Input': () => ({ placeholder: 'Name', className: 'w-56' }),
  'ui/calendar#Calendar': () => ({ mode: 'single', selected: new Date(2026, 11, 26), defaultMonth: new Date(2026, 11, 26) }),
  'ui/calendar#CalendarDayButton': null,
  'ui/textarea#Textarea': () => ({ placeholder: 'Notiz', className: 'w-72' }),
  'ui/label#Label': () => ({ children: 'Passwort' }),
  'ui/switch#Switch': () => ({ defaultChecked: true, 'aria-label': 'An' }),
  'LabelField#LabelField': () => ({ value: 'Bouldern' }),
  'IconButton#IconButton': () => ({ title: 'Merken', children: <Star /> }),
  'FloatingLabel#FloatingLabel': () => ({ text: 'Dezember 2026' }),
  'FloatingLabel#FloatingLabels': null,
  'LetterIndex#LetterIndex': () => ({ letters: [...'ABDEFGHJKLMNPRSTWZ#'], active: 4, className: 'h-72' }),
  'ThingAvatar#ThingAvatar': () => ({ size: 56 }),
  'Changelog#ReleaseNotes': () => ({
    className: 'w-80 bg-muted',
    release: {
      version: '1.4.0',
      at: '2026-12-26T18:05:00Z',
      commit: 'a1b2c3d4e5f6',
      summary: { 'de-DE': 'Die Karte findet mehr.', 'en-GB': 'The map finds more.' },
      changes: [
        { area: 'map', text: { 'de-DE': 'Der Umkreis lässt sich frei eingeben.', 'en-GB': 'You can type in any radius.' } },
        { area: 'security', text: { 'de-DE': 'Sitzungen enden nach 4 Wochen ohne Benutzung.', 'en-GB': 'Sessions end after 4 weeks without use.' } },
      ],
    },
  }),
  'fieldIcons#FieldIcon': () => ({ field: 'tel' }),
  'SortButton#SortButton': () => ({ labels: { relevant: 'Relevanz', name: 'Alphabet' }, up: 'name', value: { by: 'relevant', desc: true } }),
  'MatchBadge#MatchBadge': () => ({ c: { id: 'mira', name: 'Mira Sommer', sub: '', score: 0.9, evidence: [{ kind: 'name', text: 'Name' }] } }),
  'PlaceSign#PlaceSign': () => ({ mark: ':museum', size: 48 }),
  'PlaceParts#MarkTile': () => ({ mark: ':museum', size: 48 }),
  'Mark#Mark': () => ({ mark: ':cake#ff8a00', className: 'text-3xl' }),
  'Mark#LinkMark': () => ({ c: { color: '#2962ff', icon: 'favorite' } }),
  'MarkFields#SymbolField': () => ({ mark: ':cake#ff8a00' }),
  'MarkFields#ColorField': () => ({ value: '#ff8a00', optional: true }),
  'PlaceParts#CategoryBadges': (s) => ({ categories: categoriesOf(s.sync.doc, getThing(s.sync.doc, 'sternwarte')) }),
  'PlaceParts#CategoryPicker': () => ({ children: 'Kategorie hinzufügen', use: 'org' }),
  'PlaceParts#SelectionMark': (s) => ({ id: s.ids.hill }),
  'CleanupParts#CleanupEntry': () => ({ id: 'mira' }),
  'CleanupParts#CategoryBadge': () => ({ id: 'parent' }),
  'CleanupParts#Pair': () => ({ top: 'ruth', bottom: 'mira', middle: 'ist Elternteil von' }),
  'LoadingScreen#LoadingScreen': () => ({ progress: 0.6, label: 'Laden' }),
  'LoadingScreen#ProgressBar': () => ({ progress: 0.6, label: 'Laden' }),
  'Duplicates#DuplicatesRow': () => ({ n: 3 }),
  'Duplicates#DuplicateRow': () => ({ d: { ids: ['mira', 'ruth'], kind: 'person', score: 0.96, reasons: [{ what: 'Name', values: ['Mira'], same: 1 }, { what: 'E-Mail', values: ['mira@example.org'], same: 1 }, { what: 'Telefon', values: ['030 1', '030 2'], same: 0 }] }, onDone: () => {} }),
  'Inbox#InboxDialog': null,
  'Inbox#InboxCard': (s) => ({ item: { key: 'kin:x', sort: 'kin', ids: [liveLinks(s.sync.doc)[0].id], at: 0, since: Date.now() - 86_400_000 }, onAnswer: () => {} }),
  'KinshipCleanup#VagueKin': (s) => ({ linkId: liveLinks(s.sync.doc)[0].id, onDone: () => {} }),
  'KinshipCleanup#KnownKin': (s) => ({ l: liveLinks(s.sync.doc)[0], why: 'Mira ist Tochter von Ruth', onDone: () => {} }),
  'OrgCleanup#VagueOrgLink': (s) => ({ linkId: liveLinks(s.sync.doc)[0].id, onDone: () => {} }),
  'OrgCleanup#DoubleOrgLink': (s) => ({ l: liveLinks(s.sync.doc)[0], via: [], onDone: () => {} }),
  'photo/Originals#OriginalRows': () => ({ m: TWICE() }),
  'photo/Originals#OriginalsGroup': () => ({ m: TWICE() }),
  'photo/Originals#DropOriginal': null,
  'photo/StackGroup#BetterDate': () => ({ m: mediaOf('photo-1'), hint: { photo: mediaOf('photo-3'), date: { id: 'd', value: '2026-06-01T12:00' } }, onShow: () => {} }),
  'SyncRow#SyncRow': () => ({ picture: <img src={picture} alt="" className="size-full object-cover" />, title: 'Andromeda.jpg', sub: '2,1 MB · 40 %', part: 0.4, fault: 'Zeitüberschreitung, der Server antwortet nicht' }),
  'Servers#ServerChoice': () => ({ value: { name: 'Cloud', kind: 'relay', url: '' } }),
  'Servers#LimitRow': () => ({ most: 500e9, limits: [100e9, 500e9], set: () => {} }),
  'Servers#Addresses': () => ({ list: ['https://localhost:4748', 'https://192.168.178.20:4748'] }),
  'SyncRow#SyncPicture': () => ({ on: true, children: <img src={picture} alt="" className="size-full object-cover" /> }),
  'Servers#UsedAt': () => ({ url: '' }),
  'Servers#UsedBy': () => ({ used: { originals: 88_000_000, previews: 8_500_000, contacts: 310_000, data: 39_800_000, backups: 360_000, free: 910_000_000 } }),
  'StorageBar#StorageUse': () => ({ parts: { originals: 88_000_000, previews: 8_500_000, contacts: 310_000, data: 39_800_000, backups: 360_000 } }),
  'DesktopSettings#ComputerPage': () => ({
    row: SERVER,
    state: {
      settings: { server: true, atLogin: true },
      report: { state: 'running', id: 'archiv', database: 'cloud', port: 4748, folder: '/Volumes/Platte/Fotos', name: 'Mac', password: true, signedIn: true, network: true, cloud: 'https://contacts.thomasrosen.me', ips: ['192.168.178.20'], addresses: ['https://localhost:4748', 'http://localhost:4748', 'https://mac.local:4748', 'https://192.168.178.20:4748'], config: { kind: 'archive', copies: 1, files: 'folder', ignore: [], apps: [], deletes: false }, speech: { models: [{ id: 'parakeet', name: 'Parakeet TDT 0.6b v3', bytes: 671_607_391 }, { id: 'whisper', name: 'Whisper large-v3-turbo', bytes: 574_041_195 }], model: 'parakeet', now: { model: 'parakeet', state: 'loading', part: 0.43 } }, lines: [{ text: 'Mit der Cloud verbunden' }, { text: '1.204 Originale, 88 GB' }, { text: 'Liest noch 12 Dateien', part: 0.6 }] },
      version: '1.1.0',
      commit: '1acf780',
      shell: 1,
      update: { phase: 'none', at: 1 },
      platform: 'darwin',
    },
  }),
  'SortDialog#SortDialog': null,
  'DesktopSettings#DesktopStart': null,
  'SyncOverview#SyncDialog': () => ({}),
  'ServerSettings#ServerSettingsDialog': null,
  'ServerList#ServerList': null,
  'ServerList#ServerPage': null,
  'ServerList#ServerSpace': () => ({ row: SERVER }),
  'ServerList#ServerIs': () => ({ row: SERVER }),
  'Inbox#SignedOutGroup': null,
  'Servers#LoginForm': () => ({ label: 'Neu verbinden', go: async () => '', onDone: () => {} }),
  'Unsent#UnsentList': () => ({ list: UNSENT }),
  'Unsent#DownloadChanges': (s) => ({ doc: s.sync.doc }),
  'TopFade#TopFade': () => ({ className: 'h-20' }),
  'photo/things#ThingIcon': () => ({ size: 40 }),
  'photo/Here#HereDot': null,
  'money/Prices#PriceLine': (s) => ({ price: price(s) }),
  'money/Prices#PriceRow': (s) => ({ price: price(s) }),
  'money/Prices#PriceGroup': (s) => ({ id: price(s).thing ?? '' }),
  'money/Spending#BookingRow': (s) => ({ x: bookings(s)[0] }),
  'money/Spending#SpendingGroup': (s) => ({ id: bookings(s)[0].b.to ?? '' }),
  'money/BookingGroup#BookingGroup': () => ({ m: mediaOf('receipt-1')! }),
  'facts/parts#MentionIcon': () => ({ size: 32 }),
  'facts/parts#SuggestionRow': (s) => {
    const fact = liveFacts(s.sync.doc).find((f) => f.links.some((l) => l.ids.length === 1)) ?? liveFacts(s.sync.doc)[0], id = fact.links.find((l) => l.ids.length === 1)?.ids[0]
    return { s: { key: 'geburtstag', fact, label: 'Geburtstag', value: '1988-04-12', it: { id, name: 'Anna Berg', kind: 'person' }, note: 'Geburtstag • 12. April 1988', with: [], accept: () => {} } }
  },
  'DropFrame#DropFrame': () => ({ icon: <Heart className="size-6" />, label: 'Fotos hier ablegen', className: 'relative h-32 w-72' }),
  'DropFrame#DropNote': () => ({ text: '3 Fotos hinzugefügt' }),

  // ---- to type and choose
  'DatePart#DatePart': () => ({ digits: 2, placeholder: 'TT', title: 'Tag', parse: (x: string) => (x ? Number(x) : undefined) }),
  'DateInput#DateInput': () => ({ value: '1988-04-12' }),
  'DateInput#CalendarBelow': null,
  'DateInput#ApproxSelect': () => ({ value: { earlier: 2, later: 2 }, date: { y: 1988 } }),
  'DateInput#HoursApproxSelect': () => ({ value: '+1h' }),
  'TextSuggest#TextSuggest': () => ({ value: '', suggestions: ['Mobil', 'Privat', 'Arbeit'], placeholder: 'Art', className: 'w-56' }),
  'WrapInput#WrapInput': () => ({ value: 'Ein Feld, das mit dem Text wächst.' }),
  'TimePicker#TimePicker': () => ({ span: 'month', day: '2026-12-26' }),
  'NicknameField#NicknameField': (s) => ({ who: 'mira', nick: nicknamesOf(getThing(s.sync.doc, 'mira'))[0] }),
  'Identities#IdentitySwitch': () => ({ names: ['Mimi'], as: 'Mimi' }),
  'LanguageRow#LevelPicker': () => ({ value: 'B1' }),
  'LanguageRow#LevelLine': () => ({ language: 'sv', level: 'B1', start: '2022-06' }),
  'LanguageRow#LanguageGroups': (s) => ({ ...on(s, 'mira', 'lang'), props: propsOf(getThing(s.sync.doc, 'mira'), 'lang') }),
  'SocialServices#SocialServicePicker': () => ({ value: 'Mastodon' }),
  'ProfileValue#ProfileValue': () => ({ label: 'Mastodon', value: 'mira_schaut_hoch', lang: '' }),
  'FormRows#FormRow': () => ({ label: 'Name', children: 'Mira Sommer' }),
  'facts/FactInput#FactInput': () => ({ placeholder: 'Fakt hinzufügen' }),
  'chat/ChatEditor#ChatEditor': null,
  'facts/FactsGroup#FactsSection': () => ({ on: ['mira'] }),
  'facts/FactSheet#FactSheet': (s) => ({ title: 'Mai 2026', ids: liveFacts(s.sync.doc).slice(0, 2).map((f) => f.id) }),
  'facts/LinkPicker#LinkPicker': () => ({ words: 'Mira', ids: ['mira'], likely: () => ['nora', 'sofia'], linked: true }),

  // ---- menus
  'PersonPicker#PersonPicker': () => ({ label: 'Person hinzufügen', kinds: ['person'], exclude: [] }),
  'DrawingPicker#DrawingPicker': () => ({ items: [{ id: 'a', title: 'Sommer', sub: '8 Personen', search: () => 'Sommer' }, { id: 'b', title: 'Haddad', sub: '3 Personen', search: () => 'Haddad' }], current: 'a', label: 'Familie', placeholder: 'Suchen', empty: 'Nichts gefunden' }),
  'MapLinks#MapMenu': null,
  'MapLinks#MapItems': null,
  'MapLinks#MapLink': () => ({ query: { text: 'Köln' }, children: 'Köln' }),
  'PersonActions#PersonContextMenu': null,
  'PersonActions#PersonMenus': null,
  'PersonActions#BottomBar': null,
  'TreeAdd#TreeAdd': null,
  'TreeExportMenu#TreeExportMenu': (s) => ({ layout: treeLayout(s.sync.doc, familiesOf(s.sync.doc).list[0], DEFAULT_TREE_OPTIONS) }),
  'SheetPopup#SheetActions': null,
  'SheetPopup#SheetPopup': null,

  // ---- lines and groups
  'Help#HelpButton': () => ({ id: 'transcripts' }),
  'Help#HelpFoot': () => ({ id: 'search' }),
  'Help#HelpTitle': null,
  'Help#HelpWindow': null,
  'Help#MenuHelp': null,
  'Help#HelpRow': () => ({ help: helpOf('transcripts')! }),
  'Help#HelpPage': () => ({ id: 'transcripts' }),
  'Help#HelpText': () => ({ text: helpOf('transcripts')!.text }),
  'ListRow#ListRow': () => ({ top: true, children: 'Mira Sommer' }),
  'ListRow#RowText': () => ({ title: 'Mira Sommer', sub: 'Köln' }),
  'ListRow#RowLine': () => ({ children: 'Köln' }),
  'ListRow#PickRow': () => ({ children: 'Mira Sommer' }),
  'ListRow#MoreRow': () => ({ icon: <Star />, title: 'Alle 12 anzeigen', sub: 'Amir, Sofia, Ben' }),
  'Notice#Notice': () => ({ children: 'Ende liegt vor dem Beginn.' }),
  'Areas#Areas': () => ({ page: 'familie' }),
  'Areas#AreasDialog': null,
  'AreaAll#AreaAll': () => ({ id: 'familie', way: 'move' as const, onNew: () => {}, onDone: () => {} }),
  'AreaAll#AreaAllRows': () => ({ id: 'familie', onOpen: () => {} }),
  'AreaPicker#AreaPicker': () => ({ item: { areas: [MAIN, 'familie'], mayTakeOut: () => true }, apply: () => {} }),
  'AreaPicker#EntryAreas': (s) => ({ prop: propsOf(getThing(s.sync.doc, 'mira'), 'tel')[0][1] }),
  'AreaPicker#ThingAreas': (s) => ({ thing: getThing(s.sync.doc, 'mira') }),
  'AreaPicker#MediaAreas': () => ({ media: { ...mediaOf('photo-1')!, props: { ...mediaOf('photo-1')!.props, areas: [MAIN, 'familie'] } } }),
  'AreaPicker#AreaTicks': () => ({ value: [MAIN, 'familie'], onChange: () => {} }),
  'AreaLine#AreaLine': (s) => ({ area: { ...areaInfo(s.sync.doc, 'familie'), right: 'read' as const }, note: tr('areas.only-read') }),
  'AreaLine#RightIcon': () => ({ right: 'write' as const }),
  'AreaLine#AreaName': (s) => ({ area: areaInfo(s.sync.doc, 'familie') }),
  // shown and placed by who draws it: here as it looks while the mouse is down
  'Picking#Picking': null,
  'Picking#AreaFrame': () => ({ box: { l: 0, t: 0, r: 200, b: 120 }, on: true }),
  'PersonActions#PickItems': () => ({ picks: ['mira'] }),
  'Choosing#Choosing': () => ({ ref: (el: HTMLDivElement | null) => void (el && Object.assign(el.style, { display: 'block', position: 'relative', width: '160px', height: '90px' })) }),
  'AreaNotes#AreaNote': () => ({ note: 'refused' }),
  'AreaNotes#AreaNotes': null,
  'Empty#Empty': () => ({ icon: Bell, title: 'Keine Termine', text: 'Hier stehen die nächsten Termine.' }),
  'PageTop#PageTop': (s) => ({ picture: <ThingAvatar thing={getThing(s.sync.doc, 'mira')} size={96} />, title: 'Mira Sommer', kind: 'Person' }),
  'Grouped#Group': () => ({ title: 'Kontakt', children: 'Inhalt' }),
  'Grouped#AddRowContent': null,
  'Grouped#AddRow': () => ({ label: 'Adresse hinzufügen' }),
  'EventRow#SpecialDayRow': (s) => ({ day: specialDays(s.sync.doc)[0] }),
  'EventRow#EventsGroup': () => ({ id: 'mira', role: 'guest' }),
  'EventRow#DateTile': (s) => ({ event: night(s) }),
  'EventRow#EventRow': () => ({ who: true, people: true }),
  'LinkSummary#LinkSummary': (s) => ({ l: link(s), id: 'mira' }),
  'PersonConnections#ConnectionRow': (s) => ({ id: 'mira', tie: tiesOf(s.sync.doc, 'mira').others[0], why: 'newest' }),
  'LinkDetails#LinkDetailRows': (s) => ({ l: link(s, 'mira', 'fuehrungen'), target: 'org' }),
  'AddressRow#AddressRow': (s) => on(s, 'mira', 'adr'),
  'AddressPeople#PersonRow': (s) => ({ matches: addressMatches(s.sync.doc, 'streetAddress', address(s)).exact.slice(0, 1) }),
  'AddressPeople#BackTo': null,
  'AddressPeople#AddressPeople': (s) => ({ facet: 'streetAddress', parts: address(s) }),
  'PlacePanel#PlacePanel': (s) => ({ facet: 'streetAddress', parts: address(s) }),
  'Finds#TokenIcon': () => ({ token: { k: 'thing', id: 'mira' } }),
  'Finds#AllFinds': null,
  'Search#SearchPill': () => ({ bar: { current: null } }),
  'PlacePanel#SearchAgain': (s) => ({ target: targetOf('streetAddress', address(s)) }),
  'Fields#InfoButton': (s) => on(s, 'mira', 'tel'),
  'Fields#LabelInput': (s) => ({ def: on(s, 'mira', 'tel').def, value: 'Mobil' }),
  'Fields#RowMenu': () => ({ copy: '+49 221 5550123' }),
  'PeriodFields#PeriodFields': (s) => on(s, 'mira', 'adr'),
  'PeriodFields#PeriodButton': (s) => on(s, 'mira', 'tel'),
  'PeriodFields#FieldComment': null,
  'PeriodFields#CommentToggle': null,
  'Fields#PropRow': (s) => on(s, 'mira', 'tel'),
  'FieldPeople#FieldPeople': null,
  'Notes#ThingNote': (s) => on(s, 'mira', 'note'),
  'Notes#SpotNote': () => ({ c: commentsOn('doc-audio')[0] }),
  'Notes#Notes': () => ({ on: 'doc-audio' }),
  'Notes#NewNote': () => ({ onDone: () => {} }),
  'Notes#AddNote': () => ({ onAdd: () => {} }),
  'NoteCard#NoteCard': () => ({ id: 'mira', pick: 'entry:mira/note', text: 'Die rote Decke liegt im Auto.', by: 'mira', at: 1766700000000, spot: '0:07' }),
  'NoteCard#NoteInput': () => ({ onDone: () => {} }),
  'OwnDates#OwnDates': (s) => ({ ...on(s, 'mira', 'date'), lastAdded: null }),
  'ThingEditor#ListGroup': null,
  'OrgCategories#OrgCategoriesRow': (s) => ({ thing: getThing(s.sync.doc, 'sternwarte') }),
  'OrgDetails#OrgDetails': (s) => ({ thing: getThing(s.sync.doc, 'sternwarte') }),
  'OrgStructure#OrgLinksGroup': () => ({ id: 'sternwarte' }),
  'OrgStructure#ParentMemberships': () => ({ person: 'mira', org: 'fuehrungen' }),
  'OrgStructure#DissolvedRoles': null,
  'Markdown#Markdown': () => ({ text: 'Ein Text mit **fetten** Wörtern, *schrägen* und einem [Link](https://example.org).\n\n- eins\n- zwei' }),
  'SubEvents#MainEventGroup': (s) => ({ event: eventOf(s.ids.tour, getThing(s.sync.doc, s.ids.tour)!), main: night(s) }),
  'SubEvents#PartsTimeline': (s) => ({ main: night(s), parts: subEvents(s.sync.doc, s.ids.night) }),
  'SubEvents#DayProgram': (s) => ({ main: byId(s, 'fest'), events: subEvents(s.sync.doc, s.ids.fest) }),
  'SubEvents#PartsLine': (s) => ({ main: byId(s, 'open'), events: subEvents(s.sync.doc, s.ids.open) }),
  'SubEvents#BesideRows': (s) => ({ main: night(s), events: subEvents(s.sync.doc, s.ids.night).slice(0, 1) }),
  'SubEvents#PartFaces': (s) => ({ event: byId(s, 'dinner') }),
  'Program#Program': (s) => ({ main: night(s), program: programOf(s.sync.doc, subEvents(s.sync.doc, s.ids.night), night(s)) }),
  'ui/avatar#Avatar': null,
  'calendar/day-excerpt#DayExcerpt': null,
  'calendar/segmented#Segmented': () => ({ value: 'woche', options: [{ value: 'tag', label: 'Tag' }, { value: 'woche', label: 'Woche' }, { value: 'monat', label: 'Monat' }], label: 'Zeitraum' }),
  'calendar/setting-row#ChoiceRow': () => ({ label: 'Sortieren nach', value: 'name', options: [{ value: 'name', label: 'Name' }, { value: 'neu', label: 'Neueste' }] }),
  'calendar/approx-menu#ApproxMenu': () => ({ before: 1, after: 2, steps: [{ value: 1, label: '1 Stunde' }, { value: 2, label: '2 Stunden' }, { value: 3, label: '1 Tag', apart: true }], short: '−1h +2h', texts: { exact: 'Genau', earlier: 'Früher', later: 'Später' }, label: 'Wie genau' }),

  // ---- photos and documents
  'photo/FoldedMap#FoldedMap': () => ({ l: map(), size: 140 }),
  'photo/Glass#Glass': () => ({ src: picture, at: [60, 40], w: 1200, h: 800 }),
  'photo/LabelsGroup#LabelsGroup': () => ({ m: mediaOf('photo-1') }),
  'photo/MediaView#FileIcon': () => ({ m: mediaOf('doc-pdf'), className: 'size-8' }),
  'photo/MediaView#MediaCrop': () => ({ m: mediaOf('photo-1'), size: 140, className: 'size-36', shape: { t: 'circle', x: 45, y: 46, r: 22 } }),
  'photo/MakerQuestions#MakerAnswer': () => ({ onAnswer: () => {} }),
  'photo/MakerQuestions#MakersButton': null,
  'photo/PaperEditor#PaperEditor': () => ({ m: mediaOf('photo-7') }),
  'photo/PaperRows#PaperRows': () => ({ m: mediaOf('photo-7') }),
  'photo/PhotoPanel#PhotoPanel': () => ({ id: 'photo-1' }),
  'photo/PhotoRows#PhotoRows': () => { const photos = Array.from({ length: 12 }, (_, i) => mediaOf(`photo-${i + 1}`)!); return { photos, all: photos } },
  'photo/SheetEditor#SheetEditor': () => ({ m: mediaOf('photo-7') }),
  'photo/SheetGroup#SheetRows': () => ({ m: mediaOf('photo-7') }),
  'photo/StackGroup#StackGroup': () => ({ m: mediaOf('photo-1') }),
  'photo/StackGroup#SimilarGroup': () => ({ m: mediaOf('photo-1') }),
  'photo/pictureSearch#PictureIcon': () => ({ id: 'photo-1', size: 40 }),
  'photo/pictureSearch#LikeChoice': null,
  'photo/Steps#UploadRing': null,
  'photo/Steps#StepsButton': null,
  'comments/Comments#CommentFace': () => ({ by: 'mira' }),
  'comments/Comments#MiniNote': () => ({ children: 'nicht sicher, ob aktuell' }),
  'comments/Comments#CommentPin': null,
  'comments/Comments#CommentLayer': null,
  'comments/Comments#CommentWindow': null,
  'doc/WavePlayer#WavePlayer': () => ({ m: mediaOf('doc-audio') }),
  'doc/Voices#VoiceLanes': () => ({ voices: voicesOf(mediaOf('doc-audio')!), long: 24 }),
  'doc/Voices#SoundMarks': () => ({ sounds: noisesOf(mediaOf('doc-audio')!), long: 24, onGo: () => {} }),
  'doc/Voices#VoiceList': () => ({ m: mediaOf('doc-audio'), now: 5, onGo: () => {} }),
  'doc/AudioView#Transcripts': () => ({ m: mediaOf('doc-audio'), now: 7 }),
  'doc/Found#FoundText': () => ({ m: mediaOf('doc-pdf'), text: 'Mira kommt am 4. Juli.', found: [{ from: 0, to: 4, words: 'Mira', kind: 'thing', ids: ['mira'] }, { from: 14, to: 21, words: '4. Juli', kind: 'date', ids: ['date:day|2026-07-04|'] }] }),
  'doc/Found#NamedInText': () => ({ m: mediaOf('doc-text') }),
  'doc/Inside#Inside': () => ({ m: mediaOf('doc-text') }),
  'doc/Inside#Linked': () => ({ m: mediaOf('doc-transcript') }),
  'doc/Versions#Versions': () => ({ m: mediaOf('doc-text') }),
  'doc/Recorder#Recorder': null,
  'photo/VideoSlide#VideoSlide': null,
  'photo/marks#MarksLayer': null,
  'photo/PictureText#PhotoText': null,
  'photo/PictureText#StillText': null,
  'photo/PictureText#PictureText': () => ({ lines: [{ text: 'Eintritt frei', at: [10, 20, 60, 25] }, { text: 'مرحبا', at: [40, 55, 40, 25] }], ratio: 2, lit: true }),
  'doc/AudioView#AudioView': () => ({ m: mediaOf('doc-audio') }),
  'doc/DocThumb#DocIcon': () => ({ m: mediaOf('doc-pdf'), className: 'size-8' }),
  'doc/DocThumb#DocThumb': () => ({ m: mediaOf('doc-table'), className: 'h-40 w-32' }),
  'doc/FileTile#TileDefs': null,
  'doc/FileTile#FileTile': () => ({ m: mediaOf('doc-pdf') }),
  'doc/FileTile#EventTile': (s) => ({ event: night(s) }),
  'doc/FileTile#TaskTile': (s) => ({ task: task(s) }),
  'tasks/parts#TaskCheck': (s) => ({ task: task(s) }),
  'tasks/parts#TaskFacts': (s) => ({ task: task(s) }),
  'tasks/parts#TaskRow': (s) => ({ task: task(s), steps: (up: TaskInfo) => subTasks(s.sync.doc, up.id) }),
  'doc/GridRow#GridRow': (s) => ({ x: { part: 'event', id: night(s).id, event: night(s) }, open: false }),
  'doc/GridRow#WordsRow': () => ({ x: { part: 'file', id: 'doc-text', m: mediaOf('doc-text') }, m: mediaOf('doc-text') }),
  'doc/RecipeTile#RecipeTile': () => ({ m: mediaOf('doc-recipe') }),
  'doc/Documents#KindFilter': null,
  'doc/Documents#KindOptions': null,
  'doc/PdfMap#PdfMap': null,
  'doc/PdfView#PdfView': () => ({ m: mediaOf('doc-pdf') }),
  'doc/PickSpot#PickSpot': null,
  'doc/TableView#TableView': () => ({ m: mediaOf('doc-table') }),
  'Mention#Mention': () => ({ ids: ['jonas'] }),
  'doc/MentionPicker#MentionPicker': null,
  'PostIt#PostIt': () => ({ className: 'min-h-28 w-64 p-4 text-sm', children: 'Warm anziehen, die Kuppel ist offen.' }),
  'doc/EditorBar#EditorBar': null,
  'doc/TextEditor#TextEditor': null,
  'doc/PlainFile#PlainFile': () => ({ m: mediaOf('doc-code') }),
  'doc/GuideView#GuideView': () => ({ m: mediaOf('doc-recipe'), guide: guideOf(mediaOf('doc-recipe')!) }),
  'doc/TimerPill#TimerPill': () => ({ spot: { media: 'doc-recipe', place: 'step 3', key: 'example', label: 'Kochen', seconds: 1500 }, children: '25 Minuten' }),
  'doc/GuideView#GuideSource': () => ({ guide: guideOf(mediaOf('doc-recipe')!) }),
  'doc/TextView#TextView': () => ({ m: mediaOf('doc-text') }),
  'doc/TextFoot#DocumentFoot': () => ({ m: mediaOf('doc-text') }),
  'doc/TextFoot#TextAreas': null,
  'doc/TextFoot#WrittenBy': () => ({ m: mediaOf('doc-text'), at: Date.UTC(2026, 4, 3, 10, 30), by: 'mira' }),
  'doc/TextFoot#LinkedChip': () => ({ id: 'mira', onRemove: () => {} }),
  'doc/TextFoot#FootRow': () => ({ title: 'Gehört zu', children: 'Mira Sommer' }),

  // ---- maps
  'PlaceMap#PlaceMap': (s) => ({ placeKey: targetOf('streetAddress', address(s))?.key }),
  'PlaceThumb#PlaceThumb': () => ({ spot: [6.9561, 50.9402], width: 220, height: 140 }),
  'SpotMap#SpotMap': () => ({ center: [6.9561, 50.9402], kind: 'house', mark: ':home', moving: false }),
  'JourneyMap#JourneyMap': (s) => ({ journey: journeyOf(s.sync.doc, night(s)), day: null }),
  'JourneySheet#JourneySheet': (s) => ({ sheet: sheetsOf(journeyOf(s.sync.doc, night(s)), [map()]).all[0] ?? { l: map(), marks: [], way: [] } }),

  // ---- blocks and dialogs
  'PlacePage#PlaceSpot': (s) => ({ place: { name: 'Aussichtspunkt', parts: address(s), geo: [7.1688, 50.9655] }, mark: ':star' }),
  'PlaceParts#GeoRow': (s) => ({ place: { name: 'Aussichtspunkt', parts: address(s), geo: [7.1688, 50.9655] } }),
  'PlacePage#PlacePage': (s) => ({ id: s.ids.hill }),
  'OrgCategoryPage#OrgCategoryPage': () => ({ id: 'org-category-museum' }),
  'AreaPage#AreaPage': () => ({ id: '7.16020,50.96210,2000' }),
  'LanguagePeople#LanguagePeople': () => ({ tag: 'sv' }),
  'CoupleChildren#CoupleChildren': () => ({ a: 'mira', b: 'jonas' }),
  'EventPage#EventPage': (s) => ({ id: s.ids.night }),
  'EventEditor#EventEditor': (s) => ({ id: s.ids.night }),
  'Experience#ExperienceGroup': () => ({ id: 'mira' }),
  'KinshipInfo#KinshipInfo': () => ({ a: 'ruth', b: 'lea' }),
  'Columns#Columns': null,
  'Columns#Column': null,
  'Columns#Hero': (s) => ({ picture: <ThingAvatar thing={getThing(s.sync.doc, 'mira')} size={96} />, around: { id: 'mira' }, children: <h2 className="text-2xl font-semibold">Mira Sommer</h2> }),
  'ConnectionDialog#ConnectionFields': () => ({ value: { category: 'works-at', dir: 'ab', role: 'Leitung', start: '2017-08' }, a: 'Mira', b: 'Sternwarte', target: 'org' }),
  'ConnectionDialog#ConnectionDialog': () => ({ from: 'Mira', to: 'Sternwarte', target: 'org', value: { category: 'works-at', dir: 'ab', role: 'Leitung', start: '2017-08' } }),
  'ConnectionDialog#DirectionRow': (s) => ({ a: 'Ruth', b: 'Mira', cat: liveCategories(s.sync.doc).find((c) => c.id === 'parent'), value: 'ab' }),
  'ConnectionDialog#DirectionArrow': null,
  'FormRows#PickOne': () => ({ value: 'recipe', options: [{ value: 'recipe', label: 'Rezept' }, { value: 'howto', label: 'Anleitung' }] }),
  'Categories#CategoryFields': (s) => ({ value: draftOf(s.sync.doc, liveCategories(s.sync.doc).find((c) => c.id === 'parent')!) }),
  'Categories#CategoryPicker': () => ({ value: 'parent', ends: ['person', 'person'] }),
  'ConfirmDialog#ConfirmDialog': () => ({ title: 'Foto löschen?', text: 'Es bleibt 30 Tage im Papierkorb.', action: 'Löschen' }),
  'HolidaySheet#HolidaySheet': () => ({ holiday: holidaysOf(2026)[0] }),
  'ApiKeys#PermissionTable': () => ({ value: USUAL }),
  'ApiKeys#ApiKeyEndingDialog': () => ({ k: { title: 'Claude auf dem Handy', expiresAt: Date.now() + 20 * 86_400_000 } }),
  'ApiKeys#ApiKeyEnding': null,
  'AppleSync#AppleSyncDialog': () => ({ which: 'contacts' }),
  'VCardImport#VCardImportDialog': (s) => ({ request: cards(s) }),
  'VCardImport#ContactImport': (s) => ({ request: cards(s), contactId: 'mira' }),
  'ConnectionAdd#ConnectionAddDialog': () => ({ ends: ['sternwarte', ['person']] }),
  'PersonDialogs#HistoryDialog': () => ({ thingId: 'mira' }),
  'PhotoUpload#PhotoDropArea': null,
  'SocialPhotoImport#SocialPhotoImport': null,
  'Sources#SourceMark': (s) => ({ of: propsOf(getThing(s.sync.doc, 'mira'), 'tel')[0]?.[1] }),
  'Sources#Sources': (s) => ({ of: getThing(s.sync.doc, s.ids.trip) }),
  'Sources#NameSources': null,
  'SheetDialog#SheetDialog': () => ({ label: 'Beispiel', children: <p className="p-4 text-sm">Inhalt</p> }),
  'SheetDialog#SheetHeader': () => ({ title: 'Kategorien', subtitle: '12' }),
  'SheetDialog#RoundButton': () => ({ title: 'Merken', children: <MapPin /> }),
  'SheetNav#StepsPlace': null,
  'SheetNav#StepsBar': null,
  'SheetNav#EditPageButton': null,
  'SheetNav#PageHeader': null,
  'PageView#SelectionBody': () => ({ selection: { kind: 'things', ids: ['mira'] } }),
  'PageView#SelectionDrop': null,
  'PageView#PageView': null,
  'Usage#CountViews': null,
  'Recovery#ResetDialog': () => ({ mode: 'reload' }),
  'facts/FactsOffer#FactsOffer': null,
  'Ai#LocalRow': null,
  'Ai#ModelRow': () => ({ name: 'Parakeet', note: 'Transkripte auf „Mac“ · 672 MB', state: 'loading', part: 0.4 }),
  'ModelOffer#ModelOffer': () => ({ title: 'Transkripte auf „Mac“ schreiben', about: 'Wird geladen, 40 %', part: 0.4 }),
  'ModelOffer#SpeechOffer': null,
  'MainViewSwitch#TopBar': null,
  'Ai#AiOffer': null,
  'doc/DocumentPage#Loading': null,
  'photo/PhotoStrip#PhotoStrip': (s) => ({ id: mediaWith(s.sync.doc, 'mira').length ? 'mira' : 'sofia' }),
}
