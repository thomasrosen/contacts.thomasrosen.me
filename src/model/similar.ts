import type { ListKey } from './carddav'
import { displayName, kindOf, propsOf, propValue, val } from './ops'
import { KIND, type YThing } from './schema'

/* How alike two names are, and how phone numbers, e-mails and profiles are compared: for vCards (vcardImport.ts) and duplicates (duplicates.ts). */

export const normName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

function bigrams(s: string) {
  const out = new Map<string, number>()
  const t = ` ${s} `
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2)
    out.set(g, (out.get(g) ?? 0) + 1)
  }
  return out
}
function dice(a: string, b: string) {
  if (!a || !b) return 0
  if (a === b) return 1
  const A = bigrams(a)
  const B = bigrams(b)
  let both = 0
  let total = 0
  for (const [g, n] of A) {
    both += Math.min(n, B.get(g) ?? 0)
    total += n
  }
  for (const n of B.values()) total += n
  return (2 * both) / total
}
/** Words that match (equal, or one the start of the other: "Tom" ~ "Tomas"), relative to both names. */
function tokenScore(a: string, b: string) {
  const A = a.split(' ').filter(Boolean)
  const B = b.split(' ').filter(Boolean)
  if (!A.length || !B.length) return 0
  const used = new Set<number>()
  let hits = 0
  for (const x of A) {
    const i = B.findIndex((y, j) => !used.has(j) && (x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))))
    if (i < 0) continue
    used.add(i)
    hits += A.length === 1 || B.length === 1 ? 0.9 : 1
  }
  return (2 * hits) / (A.length + B.length)
}

/** 0 … 1: how similar a name is to one of a thing's names. */
export function nameScore(name: string, t: YThing) {
  const q = normName(name)
  if (!q) return 0
  const names =
    kindOf(t) === KIND.org
      ? propsOf(t, 'name').map(([, p]) => propValue(p))
      : [
          displayName(t),
          [val(t, 'givenName'), val(t, 'familyName')].join(' '),
          ...propsOf(t, 'nickname').map(([, p]) => propValue(p)),
          ...propsOf(t, 'nickname').map(([, p]) => `${propValue(p)} ${val(t, 'familyName')}`),
        ]
  let best = 0
  for (const n of names) {
    const c = normName(n)
    if (!c) continue
    if (c === q) return 1
    best = Math.max(best, dice(q, c) * 0.95, tokenScore(q, c) * 0.95)
  }
  return best
}

export const NORM: Partial<Record<ListKey, (v: string) => string>> = {
  tel: (v) => v.replace(/[^\d]/g, '').replace(/^(00|0)/, '').slice(-9),
  email: (v) => v.trim().toLowerCase(),
  social: (v) => v.trim().toLowerCase().replace(/^@/, ''),
}
