import type * as Y from 'yjs'
import { tr } from '../i18n'
import { clockText, dateText, dayOnly, MONTH_NAMES, monthText } from '../i18n/when'
import { kmBetween } from './eventTime'
import type { LngLat } from './geoData'
import { linkedName, linkedNow, mediaIn } from './facts'
import { labelId, NAMELESS, PLAIN_LABELS } from './mediaLabels'
import { displayName, getThing, kindOf, val } from './ops'
import { livePlaces, orgCategories, placeTitle } from './places'
import { pileKind, pileOf, type Pile, type PileKind, type PileType } from './piles'
import { KIND } from './schema'

/*
 * What a stack of the gallery is called: the event or the document, else what most in it have in common
 * (`about`, pileUnits.ts): a title, or some of places, people, organisations, things and labels.
 * Where nothing is known, when and where its photos were taken.
 */

/** So near is still at a place, and in a town (km). */
const AT = 0.2, TOWN = 12

/** The towns this device knows from the address book (stacked.ts); the server knows none. Nobody else is asked where a photo was taken. */
let towns: (doc: Y.Doc) => [name: string, at: LngLat][] = () => []
export const setTowns = (f: typeof towns) => void (towns = f)
function nearest<T>(at: LngLat, list: T[], spot: (x: T) => LngLat | undefined, within: number): T | undefined {
  let best: T | undefined, km = within
  for (const x of list) {
    const s = spot(x), d = s ? kmBetween(at, s) : Infinity
    if (d < km) [best, km] = [x, d]
  }
  return best
}
/** A street or a town is no such place: its spot is only somewhere in it. */
const placeAt = (doc: Y.Doc, at: LngLat, sees: (id: string) => boolean) => nearest(at, livePlaces(doc).filter((p) => !p.part && sees(p.id)), (p) => p.geo, AT)
const townAt = (doc: Y.Doc, at: LngLat | undefined) => (at && nearest(at, towns(doc), (t) => t[1], TOWN)?.[0]) ?? ''
/** The town of the address book a spot is in, '' if it is in none. */
export const knownTown = (doc: Y.Doc, at: LngLat): string => townAt(doc, at)
function placeName(doc: Y.Doc, at: LngLat | undefined, { sees = () => true }: Knows) {
  const place = at && placeAt(doc, at, sees)
  return place ? placeTitle(place) : townAt(doc, at)
}

const partsAt = (at: number) => {
  const t = new Date(at)
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() }
}
/** "3. Mai 2025", "1.–14. Mai 2025", "28. April – 3. Mai 2025"; this year goes without saying. */
export function daysText(from: number, to: number) {
  // a night out belongs to the day it began
  const a = partsAt(from), b = to - from < 18 * 3_600_000 ? a : partsAt(to), y = b.y === new Date().getFullYear() ? undefined : b.y
  const end = dateText({ ...b, y }, MONTH_NAMES)
  if (a.y === b.y && a.m === b.m && a.d === b.d) return end
  const start = a.y === b.y && a.m === b.m ? dayOnly(a.d) : ''
  return start ? `${start}–${end}` : `${dateText({ ...a, y: a.y === b.y ? undefined : a.y }, MONTH_NAMES)} – ${end}`
}

/** Longer times only by their months: "Mai 2019 – Juli 2025" */
function timeText(from: number, to: number) {
  if (to - from < 62 * 24 * 3_600_000) return daysText(from, to)
  const [a, b] = [partsAt(from), partsAt(to)]
  return a.y === b.y ? `${MONTH_NAMES[a.m - 1]} – ${monthText(b.y, b.m)}` : `${monthText(a.y, a.m)} – ${monthText(b.y, b.m)}`
}

const TYPES: Record<PileType, string> = { person: tr('common.persons'), org: tr('common.orgs'), place: tr('common.places'), event: tr('common.events'), task: tr('common.tasks'), fact: tr('common.facts'), topic: tr('common.things'), recipe: tr('views.recipes'), note: tr('common.notes'), image: tr('common.photos'), video: tr('documents.videos'), shot: tr('piles.screenshots'), pdf: 'PDFs', table: tr('documents.tables'), text: tr('documents.texts'), audio: tr('common.audio'), file: tr('documents.others') }

/** So many names stand next to each other, and so long they may be. */
const NAMES = 5, LONG = 60
/** Who may be named by whom, as far as not everybody may see everything (an API key), and what files are called that are not at hand. */
export type Knows = { sees?: (id: string) => boolean; file?: (id: string) => { name: string; props: { title?: string } } | undefined }
type Name = { text: string; /** what counts first when there are several */ rank: number; id: string }

/** What most in it have in common, the most telling first. */
function common(doc: Y.Doc, p: Pile, { sees = () => true, file }: Knows): Name[] {
  const out = new Map<string, Name & { person?: string }>(), self = pileOf(p.id)
  const add = (text: string, rank: number, id: string, person?: string) => {
    const t = text.trim()
    if (t && ![...out.values()].some((n) => n.text === t || n.id === id)) out.set(id, { text: t, rank, id, person })
  }
  // what a stack by what belongs together began with is what tells it from those next to it
  const seed = pileKind(p.id) === 'match' ? self : ''
  // a recipe by what it is called in there; the name of a file is none
  if (seed && p.name) add(p.name, 6, seed.slice(5))
  for (const [tag, share] of p.about ?? []) {
    const at = tag.indexOf(':'), kind = tag.slice(0, at), id = tag.slice(at + 1), n = share / 100 + (tag === seed || (kind === 'town' && seed.startsWith('cell:')) ? 5 : 0)
    if (kind === 'title') add(id, 9, tag)
    else if (kind === 'word') add(id, 0.75 * n, tag)
    else if (kind === 'file') {
      const title = id !== self && file?.(id)?.props.title
      if (title) add(title, 1.1 * n, id)
    } else if (kind === 'label') {
      const label = NAMELESS.has(id) ? undefined : orgCategories(doc).find((c) => c.id === id && !c.front)
      if (label) add(label.label, (PLAIN_LABELS.has(id) ? 0.1 : 0.5) * n, id)
    } else if (kind === 'on') {
      const now = mediaIn(id) ? '' : linkedNow(doc, id), t = now && getThing(doc, now), what = t ? kindOf(t) : ''
      if (!t || now === self || !sees(now)) continue
      add(linkedName(doc, now), (what === KIND.person ? 1 : what === KIND.event ? 1.3 : 1.15) * n, now, what === KIND.person ? now : undefined)
    } else if (kind === 'spot' || kind === 'town') {
      const [lng, lat] = id.split(',').map(Number), place = kind === 'spot' ? placeAt(doc, [lng, lat], sees) : undefined
      if (place) add(placeTitle(place), 1.2 * n, place.id)
      else if (kind === 'town') add(townAt(doc, [lng, lat]), 0.6 * n, tag)
    }
  }
  // that a town is a town goes without saying
  if ([...out.keys()].some((id) => id.startsWith('town:'))) out.delete(labelId('city'))
  const names = [...out.values()].sort((a, b) => b.rank - a.rank)
  // several people by their first names
  const short = names.length > 1 ? names.map((n) => (n.person ? { ...n, text: val(getThing(doc, n.person), 'givenName').trim() || n.text } : n)) : names
  // a word of a title may be the first name of somebody in it
  return short.filter((n, i) => !n.id.startsWith('word:') || !short.some((x, j) => j !== i && x.text === n.text))
}
/** As many as fit; a title stands alone, and words of a title only where nothing else is known. */
function listed(names: Name[], most = NAMES): Name[] {
  if (names[0]?.rank === 9) return names.slice(0, 1)
  const better = names.filter((n) => !n.id.startsWith('word:') || n.rank > 1), out = (better.length ? better : names).slice(0, most)
  while (out.length > 1 && out.map((n) => n.text).join(', ').length > LONG) out.pop()
  return out
}

/** `sub`: what else is worth knowing, '' when there is nothing. */
export function pileName(doc: Y.Doc, p: Pile, knows: Knows = {}): { title: string; sub: string } {
  const kind = pileKind(p.id), of = pileOf(p.id), when = p.to ? timeText(p.from, p.to) : ''
  if (kind === 'event') return { title: displayName(getThing(doc, of)), sub: when }
  if (kind === 'doc') return { title: p.name || tr('piles.guide'), sub: '' }
  if (kind === 'type') return { title: TYPES[of as PileType] ?? '', sub: '' }
  if (kind === 'label') return { title: orgCategories(doc).find((c) => c.id === of)?.label ?? tr('filter.stack'), sub: '' }
  const names = listed(common(doc, p, knows)), said = names.map((n) => n.text).join(', ')
  if (kind === 'year') return { title: of, sub: said }
  if (kind === 'month') return { title: monthText(...(of.split('-').map(Number) as [number, number])), sub: said }
  if (kind === 'trip') return { title: said || townAt(doc, p.at) || tr('piles.trip'), sub: when }
  if (kind === 'match') return said ? { title: said, sub: when } : { title: when || placeName(doc, p.at, knows) || tr('filter.stack'), sub: when && placeName(doc, p.at, knows) }
  const [a, b] = [p.from, p.to].map(clockText), time = kind === 'day' ? when : a === b ? a : `${a}–${b}`, place = placeName(doc, p.at, knows)
  return said ? { title: said, sub: [time, names.some((n) => n.text === place) ? '' : place].filter(Boolean).join(' · ') } : { title: time, sub: place }
}

/** Of all stacks next to each other. Those that would be called the same are told apart by their time, which then stands first. */
export function pileNames(doc: Y.Doc, piles: Pile[], knows: Knows = { file }): Map<string, { title: string; sub: string }> {
  const out = new Map(piles.map((p) => [p.id, pileName(doc, p, knows)])), n = new Map<string, number>()
  for (const { title } of out.values()) n.set(title, (n.get(title) ?? 0) + 1)
  for (const p of piles) {
    const { title, sub } = out.get(p.id)!, [time, ...rest] = sub.split(' · ')
    if (n.get(title)! > 1 && TIMED.includes(pileKind(p.id)) && time) out.set(p.id, { title: time, sub: [title, ...rest].join(' · ') })
  }
  return out
}
/** Those with their time in the line below. */
const TIMED: PileKind[] = ['trip', 'day', 'part', 'bit', 'match']

/** The piles this device knows of (stacked.ts), to name one of which only the id is there. */
let find: (id: string) => Pile | undefined = () => undefined
let file: Knows['file']
export function setPiles(f: typeof find, files: Knows['file']) {
  find = f
  file = files
}
/** What this device shows. */
export const pileNamed = (doc: Y.Doc, p: Pile) => pileName(doc, p, { file })
export function pileLabel(doc: Y.Doc, id: string) {
  if (pileKind(id) === 'event') return displayName(getThing(doc, pileOf(id)))
  const p = find(id)
  if (!p) return tr('filter.stack')
  const { title, sub } = pileNamed(doc, p)
  return sub ? `${title} · ${sub}` : title
}
