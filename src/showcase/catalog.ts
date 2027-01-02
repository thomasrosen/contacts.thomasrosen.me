import { tr } from '@/i18n'
import scan from 'virtual:components'
import type { Component } from './types'

/*
 * What stands in the list on the left. It is made from the code: every file with a component the app
 * uses is one entry. Only the order and the group come from here, by the name of the file; what no
 * line knows is a block.
 */

export type Shape = 'circle' | 'square' | 'pill' | 'wide' | 'tall' | 'rows'
export type Entry = { /** "ui/button", also its address */ id: string; name: string; file: string; group: string; shape: Shape; doc?: string; parts: Component[]; /** entries it is used in */ usedIn: string[] }

const GROUPS: [name: string, shape: Shape, files: RegExp][] = [
  [tr('showcase.small-parts'), 'circle', /^(ui\/(button|badge|avatar|switch|toggle|label)|IconButton|ThingAvatar|PresenceDots|PlaceParts|PlaceSign|DecisionToggle|MatchBadge|fieldIcons|TopFade|DropFrame|CleanupParts|photo\/(Here|Steps|things)|doc\/DocThumb|facts\/parts|SortButton|calendar\/(calendar-dot|day-number|event-time|face-stack|more-count|now-line|day-tile))$/],
  [tr('showcase.inputs'), 'pill', /^(ui\/(input|textarea|input-group|autocomplete|combobox|checkbox|calendar)|WrapInput|TextSuggest|DateInput|DatePart|EmojiField|TimePicker|NicknameField|Identities|LanguageRow|SocialServices|ProfileValue|FormRows|NoteEditor|facts\/FactInput|chat\/ChatEditor|calendar\/(date-fields|approx-select|approx-menu|segmented|stepper|when-field|repeat-row|setting-row|view-switch|date-nav|mini-month))$/],
  [tr('showcase.menus'), 'tall', /^(ui\/(menu|popover)|PersonActions|PersonPicker|DrawingPicker|MapLinks|MapOptions|CalendarFilter|TreeAdd|TreeExportMenu|Settings|facts\/LinkPicker|SheetPopup)$/],
  [tr('showcase.rows'), 'rows', /^(ListRow|Grouped|Notice|Empty|PageTop|Columns|EventRow|LinkSummary|LinkDetails|AddressRow|Fields|FieldPeople|Notes|OwnDates|OrgCategories|Usage|Recovery|SubEvents|Markdown|calendar\/(agenda-row|guest-list|note-card|place-card|phase-list|event-header|reveal))$/],
  [tr('showcase.calendar'), 'square', /^calendar\//],
  [tr('showcase.photos'), 'square', /^(photo|doc)\//],
  [tr('showcase.maps'), 'square', /^(PlaceMap|PlaceThumb|SpotMap|JourneyMap|JourneySheet|WorldMap)$/],
  [tr('showcase.dialogs'), 'wide', /(Dialogs?|Sheet|Import|Categories|Generations|Roles|Cleanup|BulkEdit|AppleSync|PlaceAdd|UpdatePrompt|ui\/(dialog|drawer))$/],
  [tr('showcase.blocks'), 'wide', /./],
]
/** The biggest there is: a view of the app, shown as the app itself (screen.tsx). */
export const SCREENS: Record<string, string[]> = {
  PageView: ['person', 'organisation', 'termin', 'ort', 'stadt'],
  Graph: ['netzwerk'],
  WorldMap: ['karte'],
  LifePage: ['lebenslauf', 'besucht'],
  FamilyTree: ['stammbaum'],
  OrgChart: ['organigramm'],
  Calendar: ['kalender'],
  Past: ['rueckblick'],
  Events: ['termine'],
  'photo/Photos': ['fotos', 'alben'],
  'photo/PhotoViewer': ['foto'],
  'doc/Documents': ['kontakte', 'kacheln', 'dateien', 'notizen', 'rezepte'],
  'doc/DocumentPage': ['dokument', 'rezept', 'tabelle', 'aufnahme'],
  'facts/FactStart': ['fakten'],
  'facts/Topics': ['themen', 'thema'],
  'tasks/TasksView': ['tasks', 'tasksbrett'],
  'tasks/TaskPage': ['task'],
  'money/MoneyView': ['ausgaben', 'preise'],
  Dashboard: ['statistik'],
  Help: ['hilfe', 'hilfethemen'],
  Search: ['suche'],
  SearchPage: ['suchseite', 'gefunden'],
  WhoAmI: ['anmelden'],
  ThingEditor: ['bearbeiten'],
}
/** Only do something, or hold others: there is nothing to see. */
export const UNSEEN = /^(GeoSync|ScreenDrop|icon|calendar\/calendar-context)$/

export const idOf = (file: string) => file.replace(/^src\/components\//, '').replace(/\.tsx?$/, '')
const plain = (s: string) => s.replace(/^.*\//, '').replace(/[^a-z0-9]/gi, '').toLowerCase()

const files = new Map<string, Component[]>()
for (const c of scan.components) if (c.used && !UNSEEN.test(idOf(c.file))) files.set(c.file, [...(files.get(c.file) ?? []), c])

export const ENTRIES: Entry[] = [...files].map(([file, parts]) => {
  const id = idOf(file), main = parts.find((c) => plain(c.name) === plain(id)) ?? parts[0]
  const [group, shape] = id in SCREENS ? (['Screens', 'square'] as const) : GROUPS.find(([, , of]) => of.test(id))!
  return { id, name: plain(main.name) === plain(id) || parts.length === 1 ? main.name : id.replace('facts/parts', 'FactParts').replace(/^.*\//, '').replace(/(^|-)([a-z])/g, (_, __, x: string) => x.toUpperCase()), file, group, shape, doc: main.doc, parts: [main, ...parts.filter((c) => c !== main)], usedIn: [...new Set(parts.flatMap((c) => c.uses.map((u) => u.file)))].filter((f) => f !== file).map(idOf) }
})
// from small to big
const ORDER = [...GROUPS.map(([name]) => name).filter((n) => n !== tr('showcase.dialogs')), tr('showcase.dialogs'), 'Screens']
export const LISTED = ORDER.map((name) => ({ name, entries: ENTRIES.filter((e) => e.group === name).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.entries.length)
export const entryOf = (id: string) => ENTRIES.find((e) => e.id === id)
export { scan }
