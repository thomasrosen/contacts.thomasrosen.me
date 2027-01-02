import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../components/calendar/calendar.css'
import App from '../App'
import { useAppUpdate } from '@/model/appUpdate'
import { noAutofill } from '@/lib/noAutofill'
import { watchSeen } from '@/lib/seen'
import { EMPTY_FILTER } from '@/model/filter'
import { SHOWN_PARTS } from '@/model/gridViews'
import { DOC_KINDS } from '@/model/media'
import { liveThings } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUi, type UiState } from '@/state/ui'
import { KEY, ME, seed, type Seeded } from './data'
import { Alone } from './example'

/*
 * What stands in a frame of the page: the app itself with the example address book (`?screen=karte`),
 * or one example alone (`?example=ui/dialog`).
 */

const today = () => ({ day: '', span: 'month' as const })
const SCREEN: Record<string, (s: Seeded) => Partial<UiState>> = {
  kontakte: () => ({ mainView: 'contacts' }),
  person: () => ({ mainView: 'contacts', page: { kind: 'things', ids: ['mira'] } }),
  organisation: () => ({ mainView: 'contacts', page: { kind: 'things', ids: ['sternwarte'] } }),
  termin: (s) => ({ mainView: 'events', page: { kind: 'event', id: s.ids.night } }),
  ort: (s) => ({ mainView: 'map', page: { kind: 'place', id: s.ids.hill } }),
  stadt: () => ({ mainView: 'map', page: { kind: 'adr', facet: 'locality', parts: { locality: 'Bonn', country: 'DE' } } }),
  bearbeiten: () => ({ mainView: 'contacts', page: { kind: 'things', ids: ['mira'] }, history: [{ kind: 'things', ids: ['mira'] }], editThing: 'mira', sheetSnap: 'full' }),
  netzwerk: () => ({ mainView: 'graph' }),
  karte: () => ({ mainView: 'map', mapCamera: { center: [7.05, 50.93], zoom: 9.6, bearing: 0 } }),
  lebenslauf: () => ({ mainView: 'map', history: [{ kind: 'life', id: 'mira', of: 'cv' }], sheetSnap: 'peek' }),
  besucht: () => ({ mainView: 'map', history: [{ kind: 'life', id: 'mira', of: 'visited' }], sheetSnap: 'peek' }),
  stammbaum: () => ({ mainView: 'tree', treeAnchor: 'mira' }),
  organigramm: () => ({ mainView: 'orgs', orgAnchor: 'sternwarte', orgOptions: { ...useUi.getState().orgOptions, people: true } }),
  kalender: () => ({ mainView: 'events', calendar: { mode: 'month', ...today() } }),
  termine: () => ({ mainView: 'events', calendar: { mode: 'list', ...today() } }),
  rueckblick: () => ({ mainView: 'events', calendar: { mode: 'past', ...today() } }),
  fotos: () => ({ mainView: 'photos', photoPage: 'all' }),
  alben: () => ({ mainView: 'photos', photoPage: 'albums' }),
  foto: () => ({ mainView: 'photos', openPhoto: 'photo-1', photoInfo: true }),
  kacheln: () => ({ mainView: 'contacts', grids: { contacts: { as: 'tiles', parts: [...SHOWN_PARTS], kinds: [...DOC_KINDS] } } }),
  dateien: () => ({ mainView: 'files' }),
  dokument: () => ({ mainView: 'contacts', openPhoto: 'doc-text', photoInfo: true, history: [{ kind: 'photo', id: 'doc-text' }] }),
  rezept: () => ({ mainView: 'contacts', openPhoto: 'doc-recipe', history: [{ kind: 'photo', id: 'doc-recipe' }] }),
  rezepte: () => ({ mainView: 'recipes' }),
  notizen: () => ({ mainView: 'notes' }),
  tabelle: () => ({ mainView: 'contacts', openPhoto: 'doc-table' }),
  aufnahme: () => ({ mainView: 'contacts', openPhoto: 'doc-audio' }),
  fakten: () => ({ mainView: 'facts' }),
  tasks: () => ({ mainView: 'tasks' }),
  tasksbrett: () => ({ mainView: 'tasks', taskLayout: 'board' }),
  task: (s) => ({ mainView: 'tasks', history: [{ kind: 'task', id: s.ids.task }] }),
  ausgaben: () => ({ mainView: 'money', moneyPart: 'spent' }),
  preise: () => ({ mainView: 'money', moneyPart: 'prices' }),
  themen: () => ({ mainView: 'topics' }),
  thema: (s) => ({ mainView: 'topics', page: { kind: 'topic', id: liveThings(s.sync.doc, KIND.topic)[0]?.[0] } }),
  statistik: () => ({ mainView: 'stats' }),
  suche: () => ({ mainView: 'contacts', searching: true, filter: { ...EMPTY_FILTER, query: 'Sternw' } }),
  suchseite: () => ({ mainView: 'search', filter: { ...EMPTY_FILTER, query: '' } }),
  gefunden: () => ({ mainView: 'search', filter: { ...EMPTY_FILTER, query: 'Personen in Köln' } }),
  hilfe: () => ({ mainView: 'contacts', page: { kind: 'help', id: 'transcripts' } }),
  hilfethemen: () => ({ mainView: 'contacts', page: { kind: 'help', id: '' } }),
  anmelden: () => ({}),
}

// nothing in a frame moves the page around it
if (window !== window.top) {
  let used = false
  addEventListener('pointerdown', () => (used = true), true)
  const focus = HTMLElement.prototype.focus, show = Element.prototype.scrollIntoView
  HTMLElement.prototype.focus = function (options) {
    if (used) focus.call(this, { ...options, preventScroll: true })
  }
  Element.prototype.scrollIntoView = function (options) {
    if (used) show.call(this, options)
  }
}

noAutofill()
watchSeen()
// the message itself, while the new version is on its way
if (new URLSearchParams(location.search).get('example') === 'UpdatePrompt') useAppUpdate.setState({ phase: 'downloading', loaded: 2_900_000, total: 4_800_000 })
const name = new URLSearchParams(location.search).get('screen')
const root = createRoot(document.getElementById('root')!)
if (name === null) {
  root.render(
    <StrictMode>
      <Suspense>
        <Alone />
      </Suspense>
    </StrictMode>,
  )
} else {
  const seeded = await seed()
  localStorage.setItem('key', KEY)
  if (name !== 'anmelden') localStorage.setItem('userId', ME)
  useUi.getState().set(SCREEN[name]?.(seeded) ?? {})
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
