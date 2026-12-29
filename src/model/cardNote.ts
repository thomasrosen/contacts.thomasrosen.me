import type * as Y from 'yjs'
import { tr } from '../i18n'
import { addressPeriod, hasParts, partsOf } from './address'
import { addressTypeOf, collator, getThing, isPassing, propEnded, propValue, townOf, type AddressType } from './ops'
import { parsePartialDate, type PartialDate } from './period'
import { linkedPlace, orgAddress } from './places'
import type { YProp } from './schema'
import { wordText } from './words'

/*
 * What an iPhone does not get as fields of their own, so that nobody calls a number that is out of date
 * (carddav.ts): old phone numbers, email addresses and the like, and in which towns somebody lived, worked
 * or was. It stands as text after the person's own note, and is taken off again when the card comes back.
 */

/** The parts of the text, in this order. */
const OLD = { tel: 'field.old-tel', email: 'field.old-email', url: 'field.old-url', social: 'field.old-social' } as const
export type OldKey = keyof typeof OLD
export const OLD_KEYS = Object.keys(OLD) as OldKey[]
export const oldTitle = (key: OldKey) => tr(OLD[key])

/** "0151 1234 (Mobil, bis 2020)" */
function oldLine(doc: Y.Doc, value: string, p: YProp) {
  const about = [wordText(doc, String(p.get('label') ?? '').trim()), addressPeriod(p).split(' · ')[0]].filter(Boolean).join(', ')
  return value + (about ? ` (${about})` : '')
}

// ---------------------------------------------------------------- towns

const TYPES: AddressType[] = ['home', 'work', 'origin', 'visit', 'wish', '']

/** Where an address is, also one that only links to a place or an organisation. */
function town(doc: Y.Doc, p: YProp) {
  if (hasParts(partsOf(p))) return townOf(p)
  const at = linkedPlace(doc, p), org = orgAddress(getThing(doc, p.get('org') as string | undefined))
  if (at) return townOf(p, at.parts)
  if (org) return townOf(org, hasParts(partsOf(org)) ? undefined : linkedPlace(doc, org)?.parts)
  const text = propValue(p).trim()
  return townOf(p) || (p.get('place') || p.get('org') || /\d/.test(text) ? '' : text)
}

const at = (d: PartialDate) => Date.UTC(d.y, (d.m ?? 1) - 1, d.d ?? 1)
/** How long somebody was there, in days; 0 when nobody knows. A visit without an end was one day. */
function days(p: YProp, type: AddressType) {
  const start = parsePartialDate(String(p.get('start') ?? '')), end = parsePartialDate(String(p.get('end') ?? ''))
  if (!start) return 0
  const last = end ? at(end) : isPassing(type) ? at(start) : Date.now()
  return Math.max(1, (last - at(start)) / 86_400_000)
}

/** "Lived: Köln, Berlin": the towns of each label once, first where somebody was longest. */
function townLines(doc: Y.Doc, all: YProp[], sent: Set<YProp>): string[] {
  const groups = new Map<string, { label: string; type: AddressType; towns: Map<string, { name: string; days: number; times: number; sent: boolean }> }>()
  for (const p of all) {
    const name = town(doc, p)
    if (!name) continue
    const label = String(p.get('label') ?? '').trim(), type = addressTypeOf(doc, label)
    const g = groups.get(label.toLowerCase()) ?? { label, type, towns: new Map() }
    groups.set(label.toLowerCase(), g)
    const t = g.towns.get(name.toLowerCase()) ?? { name, days: 0, times: 0, sent: false }
    g.towns.set(name.toLowerCase(), t)
    t.days += days(p, type)
    t.times++
    t.sent ||= sent.has(p)
  }
  return [...groups.values()]
    // the address the iPhone has says it already
    .filter((g) => [...g.towns.values()].some((t) => !t.sent))
    .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type))
    .map((g) => {
      const towns = [...g.towns.values()].sort((a, b) => b.days - a.days || b.times - a.times || collator.compare(a.name, b.name))
      return `${g.label ? wordText(doc, g.label) : tr('field.more-addresses')}: ${towns.map((t) => t.name).join(', ')}`
    })
}

/** `old`: value and entry by field. `addresses`: all of them, `sent`: those the iPhone gets as addresses. */
export function addedNote(doc: Y.Doc, old: Record<OldKey, [string, YProp][]>, addresses: YProp[], sent: Set<YProp>): string {
  const parts = OLD_KEYS.filter((k) => old[k].length).map((k) => [`${oldTitle(k)}:`, ...old[k].map(([value, p]) => oldLine(doc, value, p))].join('\n'))
  const towns = townLines(doc, addresses, sent)
  return [...parts, ...(towns.length ? [towns.join('\n')] : [])].join('\n\n')
}

// ---------------------------------------------------------------- which address counts

const HOME = /^(privat|home|zu ?hause|wohnung)$/i
const str = (p: YProp, k: string) => String(p.get(k) ?? '').trim()

/** Of a person's addresses the one where they live and the one where they work now; the latest when there are several. */
export function currentHomeAndWork(doc: Y.Doc, all: YProp[]): YProp[] {
  const today = new Date().toISOString().slice(0, 10)
  const now = all
    .map((p, i) => ({ p, i, type: addressTypeOf(doc, p.get('label')), start: str(p, 'start').replace(/-XX.*$/, '') }))
    .filter((x) => !propEnded(x.p) && !(x.start > today.slice(0, x.start.length)))
    .sort((a, b) => (a.start === b.start ? b.i - a.i : a.start < b.start ? 1 : -1))
  const home = now.find((x) => x.type === 'home' || (!x.type && (!str(x.p, 'label') || HOME.test(str(x.p, 'label'))))) ?? now.find((x) => !x.type)
  const work = now.find((x) => x.type === 'work')
  return [home, work].flatMap((x) => (x ? [x.p] : []))
}

// ---------------------------------------------------------------- the note and what was added to it

export const joinNote = (own: string, added: string) => (own && added ? `${own}\n\n${added}` : own || added)
/** Somebody's own part of a note as it was sent. */
export const withoutAdded = (note: string, added: string) => (added && note.endsWith(added) ? note.slice(0, -added.length).replace(/\n\n$/, '') : note)

/** Is `line` what became of `was`: more than half of it is still the same at its ends? */
function editOf(line: string, was: string) {
  let a = 0, b = 0
  const n = Math.min(line.length, was.length)
  while (a < n && line[a] === was[a]) a++
  while (b < n - a && line.at(-1 - b) === was.at(-1 - b)) b++
  return a + b > line.length / 2
}

/**
 * Somebody's own part of a note that comes back changed. Their own lines are taken as they are now. What was
 * added stays out, also when it was edited or deleted there; what somebody wrote between or after it is kept.
 */
export function ownNote(note: string, added: string, next: string): string {
  const own = withoutAdded(note, added)
  if (!added || own === note) return next
  const now = next.replace(/\r\n?/g, '\n')
  if (now === note) return own
  const a = note.split('\n'), b = now.split('\n'), first = own ? own.split('\n').length : 0
  // most of it is as it was: only what lies between the same beginning and the same end is compared
  let head = 0, tail = 0
  while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++
  while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++
  const aEnd = a.length - tail, bEnd = b.length - tail
  // the longest common lines, counted from the end
  const same = Array.from({ length: aEnd - head + 1 }, () => new Uint32Array(bEnd - head + 1))
  const common = (i: number, j: number) => same[i - head][j - head]
  for (let i = aEnd - 1; i >= head; i--) for (let j = bEnd - 1; j >= head; j--) same[i - head][j - head] = a[i] === b[j] ? common(i + 1, j + 1) + 1 : Math.max(common(i + 1, j), common(i, j + 1))
  const mine = a.slice(0, Math.min(head, first)), after: string[] = []
  for (let i = head, j = head; i < aEnd || j < bEnd; ) {
    const kept = () => i < aEnd && j < bEnd && a[i] === b[j]
    if (kept()) {
      if (i < first) mine.push(b[j])
      i++
      j++
      continue
    }
    const from = i, gone: string[] = [], put: string[] = []
    while ((i < aEnd || j < bEnd) && !kept()) {
      if (j >= bEnd || (i < aEnd && common(i + 1, j) >= common(i, j + 1))) gone.push(a[i++])
      else put.push(b[j++])
    }
    const inAdded = gone.slice(Math.max(0, first - from)).filter((l) => l.trim())
    for (const line of put) {
      const longer = inAdded.find((l) => line.startsWith(l))
      if (longer !== undefined) after.push(line.slice(longer.length).trim())
      else if (!inAdded.some((l) => editOf(line, l))) (from <= first ? mine : after).push(line)
    }
  }
  mine.push(...a.slice(aEnd, Math.max(aEnd, first)))
  return joinNote(mine.join('\n').trimEnd(), after.join('\n').trim())
}
