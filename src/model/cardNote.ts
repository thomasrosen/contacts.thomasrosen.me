import type * as Y from 'yjs'
import { tr } from '../i18n'
import { addressPeriod } from './address'
import { townsOf } from './life'
import { addressTypeOf, type AddressType } from './ops'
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

/** "Lived: Köln, Berlin": the towns of each label once, first where somebody was longest. */
function townLines(doc: Y.Doc, all: YProp[], sent: Set<YProp>): string[] {
  const groups = new Map<string, { label: string; at: YProp[] }>()
  for (const p of all) {
    const label = String(p.get('label') ?? '').trim(), key = label.toLowerCase()
    groups.set(key, { label: groups.get(key)?.label ?? label, at: [...(groups.get(key)?.at ?? []), p] })
  }
  return [...groups.values()]
    .map((g) => ({ ...g, type: addressTypeOf(doc, g.label), towns: townsOf(doc, g.at) }))
    // the address the iPhone has says it already
    .filter((g) => g.towns.some((t) => !t.at.some((p) => sent.has(p))))
    .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type))
    .map((g) => `${g.label ? wordText(doc, g.label) : tr('field.more-addresses')}: ${g.towns.map((t) => t.name).join(', ')}`)
}

/** `old`: value and entry by field. `addresses`: all of them, `sent`: those the iPhone gets as addresses. */
export function addedNote(doc: Y.Doc, old: Record<OldKey, [string, YProp][]>, addresses: YProp[], sent: Set<YProp>): string {
  const parts = OLD_KEYS.filter((k) => old[k].length).map((k) => [`${oldTitle(k)}:`, ...old[k].map(([value, p]) => oldLine(doc, value, p))].join('\n'))
  const towns = townLines(doc, addresses, sent)
  return [...parts, ...(towns.length ? [towns.join('\n')] : [])].join('\n\n')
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
