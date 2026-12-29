import type * as Y from 'yjs'
import { tr } from '../i18n'
import { duplicateOrgs } from './orgCleanup'
import { displayName, getThing, linksBetween, liveThings, profileKey, profileOfProp, propsOf, propValue, resolveWho, val } from './ops'
import { getRoots, KIND, type YThing } from './schema'
import { nameScore, NORM, normName } from './similar'

/*
 * What is probably there more than once: people, organisations and things. Fixed rules, so that it is
 * the same everywhere and one can say why. The percentage is no measured probability but how much
 * speaks for it:
 *
 * - The same e-mail, phone number, profile or website and the same name: 93 % and more with each one more
 * - Only the same full name: 70 %, more if one of the two has hardly anything in it, less if both have
 *   e-mails or numbers but none is the same
 * - The same birthday adds to it, another one speaks against it, just as a connection between the two
 * - A shared number alone is not enough: families share them
 *
 * From `SURE_PAIR` on merging is suggested, below that having a look.
 */

export const SURE_PAIR = 0.9
const SHOWN = 0.6
/** A name so many have says nothing (all without a last name). */
const CROWD = 40

/** `same`: 1 the same, 0 different, in between alike. */
export type Reason = { what: string; values: string[]; same: number }
export type Duplicate = { /** the oldest first, which stays */ ids: string[]; kind: string; score: number; reasons: Reason[] }

type Looked = { id: string; t: YThing; name: string; words: string[]; by: Map<string, Map<string, string>>; born: string; much: number }
const WHAT = { email: 'common.email', tel: 'common.phone', social: 'common.online-profile', url: 'field.website' } as const
const site = (v: string) => v.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '')

function look(doc: Y.Doc, id: string, t: YThing): Looked {
  const by = new Map<string, Map<string, string>>()
  for (const key of ['email', 'tel', 'social', 'url'] as const) {
    const all = propsOf(t, key).flatMap(([, p]): [string, string][] => {
      const v = propValue(p).trim()
      if (key !== 'social') return [[key === 'url' ? site(v) : NORM[key]!(v), v]]
      const { user } = profileOfProp(doc, p), label = String(p.get('label') ?? '')
      return v ? [[`${label.toLowerCase()}/${profileKey(doc, label, v)}`, user ?? v]] : []
    })
    const good = new Map(all.filter(([k]) => k.length >= 5))
    if (good.size) by.set(key, good)
  }
  const name = displayName(t), born = propsOf(t, 'date').find(([, p]) => String(p.get('label') ?? '').toLowerCase() === 'geburtstag')
  return { id, t, name, words: normName([val(t, 'givenName'), val(t, 'familyName'), val(t, 'name'), ...propsOf(t, 'nickname').map(([, p]) => propValue(p))].join(' ')).split(' ').filter((w) => w.length > 1), by, born: born ? propValue(born[1]) : '', much: propsOf(t).filter(([, p]) => propValue(p).trim()).length }
}

/** 0 to 1, and what speaks for and against it. */
function compare(doc: Y.Doc, a: Looked, b: Looked): { score: number; reasons: Reason[] } {
  const name = normName(a.name) === normName(b.name) ? 1 : Math.min(0.99, Math.max(nameScore(a.name, b.t), nameScore(b.name, a.t)))
  const reasons: Reason[] = [{ what: tr('common.name'), values: [a.name, b.name], same: name }]
  let same = 0, differs = 0
  for (const [key, text] of Object.entries(WHAT)) {
    const x = a.by.get(key), y = b.by.get(key)
    if (!x || !y) continue
    const hits = [...x].filter(([k]) => y.has(k))
    if (hits.length) same++
    else differs++
    reasons.push({ what: tr(text), values: hits.length ? hits.map(([, v]) => v) : [[...x.values()].join(', '), [...y.values()].join(', ')], same: hits.length ? 1 : 0 })
  }
  // "1990" and "1990-05-03" don't contradict each other
  const born = !a.born || !b.born ? undefined : a.born.startsWith(b.born) || b.born.startsWith(a.born)
  if (born !== undefined) reasons.push({ what: tr('facts.birthday'), values: born ? [a.born.length > b.born.length ? a.born : b.born] : [a.born, b.born], same: born ? 1 : 0 })
  const full = normName(a.name).includes(' '), exact = name === 1
  let score: number
  if (same) score = exact ? 0.93 + 0.02 * (same - 1) + (born ? 0.02 : 0) : name >= 0.6 ? 0.6 + 0.25 * name + 0.05 * (same - 1) + (born ? 0.1 : 0) : same > 1 ? 0.45 + 0.1 * same : 0.4
  else if (exact) score = (full ? 0.7 : 0.45) + (born ? 0.22 : 0) + (Math.min(a.much, b.much) <= 3 && !differs ? 0.1 : 0) - (differs ? 0.08 : 0)
  else score = born && name >= 0.8 ? 0.45 + 0.25 * name : 0.55 * name
  if (born === false) score -= 0.35
  // whoever is connected was entered as two on purpose: father and son of the same name
  if (linksBetween(doc, a.id, b.id).length) score -= 0.3
  return { score: Math.min(0.99, Math.max(0, score)), reasons }
}

// ---- not the same, somebody said

const APART = 'apart:'
const pairKey = (a: string, b: string) => APART + [a, b].sort().join('|')
/** Pairs that are two, with whoever they were merged into since. */
function saidApart(doc: Y.Doc): Set<string> {
  const out = new Set<string>()
  for (const [key, on] of getRoots(doc).meta.entries()) {
    if (!key.startsWith(APART) || !on) continue
    const [a, b] = key.slice(APART.length).split('|').map((x) => resolveWho(doc, x))
    out.add(pairKey(a, b))
  }
  return out
}
const pairsOf = (ids: string[]) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => pairKey(a, b)))
/** They are not the same (or, `on` false, nobody knows any more): said for everybody. */
export function keepApart(doc: Y.Doc, ids: string[], on = true) {
  const { meta } = getRoots(doc)
  doc.transact(() => {
    for (const k of pairsOf(ids)) {
      if (on) meta.set(k, true)
      else for (const key of [...meta.keys()]) if (key.startsWith(APART) && pairKey(...(key.slice(APART.length).split('|').map((x) => resolveWho(doc, x)) as [string, string])) === k) meta.delete(key)
    }
  })
}

/** The surest first. `apart`: those somebody said are not the same. */
export function duplicates(doc: Y.Doc): { found: Duplicate[]; apart: Duplicate[] } {
  const said = saidApart(doc), found: Duplicate[] = [], apart: Duplicate[] = []
  const age = (id: string) => (getThing(doc, id)?.get('createdAt') as number) ?? 0
  const orgs = new Set(duplicateOrgs(doc).flatMap(pairsOf))
  for (const kind of [KIND.person, KIND.org, KIND.topic]) {
    const all = liveThings(doc, kind).map(([id, t]) => look(doc, id, t)).filter((x) => x.words.length || x.by.size), at = new Map(all.map((x) => [x.id, x]))
    // only what has a word of the name, or a number, in common is compared
    const boxes = new Map<string, string[]>()
    const put = (key: string, id: string) => void (boxes.get(key)?.push(id) ?? boxes.set(key, [id]))
    for (const x of all) {
      put(`= ${normName(x.name)}`, x.id)
      if (kind === KIND.person) for (const w of new Set(x.words)) put(`w ${w}`, x.id)
      for (const [key, m] of x.by) for (const v of m.keys()) put(`${key} ${v}`, x.id)
    }
    const pairs = new Map<string, { a: string; b: string; score: number; reasons: Reason[] }>()
    for (const ids of boxes.values()) {
      if (ids.length < 2 || ids.length > CROWD) continue
      ids.forEach((a, i) => {
        for (const b of ids.slice(i + 1)) {
          const key = pairKey(a, b)
          if (a === b || pairs.has(key)) continue
          const c = compare(doc, at.get(a)!, at.get(b)!), named = c.reasons[0].same === 1
          // departments and branches share names (orgCleanup.ts); of a thing there is nothing but its name
          if (kind === KIND.org) c.score = !named ? 0 : !orgs.has(key) ? Math.min(c.score, 0.5) : c.score
          if (kind === KIND.topic) c.score = named ? 0.95 : 0
          pairs.set(key, { a, b, ...c })
        }
      })
    }
    // the surest find each other first; a weaker one never makes a sure group doubtful: it comes once that is merged
    const group = new Map<string, { ids: string[]; score: number }>(), two: typeof pairs = new Map()
    for (const [key, p] of [...pairs].filter(([, p]) => p.score >= SHOWN).sort(([, x], [, y]) => y.score - x.score)) {
      if (said.has(key)) {
        two.set(key, p)
        continue
      }
      const x = group.get(p.a), y = group.get(p.b)
      if (x && x === y) continue
      const ids = [...(x?.ids ?? [p.a]), ...(y?.ids ?? [p.b])]
      if (((x && x.score >= SURE_PAIR) || (y && y.score >= SURE_PAIR)) && p.score < SURE_PAIR) continue
      if (pairsOf(ids).some((k) => said.has(k))) continue
      const g = { ids, score: p.score }
      for (const id of ids) group.set(id, g)
    }
    const whole = (ids: string[], score: number): Duplicate => {
      const sorted = [...ids].sort((a, b) => age(a) - age(b)), p = pairs.get(pairKey(sorted[0], sorted[1])) ?? compare(doc, at.get(sorted[0])!, at.get(sorted[1])!)
      return { ids: sorted, kind, score, reasons: p.reasons }
    }
    for (const g of new Set(group.values())) found.push(whole(g.ids, g.score))
    for (const p of two.values()) apart.push(whole([p.a, p.b], p.score))
  }
  const order = (a: Duplicate, b: Duplicate) => b.score - a.score || displayName(getThing(doc, a.ids[0])).localeCompare(displayName(getThing(doc, b.ids[0])))
  return { found: found.sort(order), apart: apart.sort(order) }
}
