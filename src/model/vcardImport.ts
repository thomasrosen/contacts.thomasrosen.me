import type * as Y from 'yjs'
import { parseProps, parseVCard, unesc, LIST_KEYS, NAME_KEYS, type CardModel, type Entry, type ListKey, type Prop } from './carddav'
import { hasParts } from './address'
import {
  addLink,
  addPhoto,
  uid,
  addProp,
  createThing,
  currentPhoto,
  displayName,
  getThing,
  kindOf,
  linksBetween,
  liveCategories,
  liveThings,
  personSubInfo,
  propsOf,
  propValue,
  setVal,
  val,
} from './ops'
import { KIND, type Direction, type YThing } from './schema'
import { resizePhoto, storePhoto } from './photos'

/*
 * vCard import into an existing contact (or as new contacts), as normal changes (ops.ts), so every
 * value keeps who/when and shows up in the history.
 *
 * Everything that is certain is taken over right away: names that are still empty, phone numbers,
 * e-mails, links, addresses, dates, social media, notes, a photo when there is none yet. Only values
 * that aren't there yet are added (compared like the CardDAV sync does: phone numbers by digits,
 * e-mails case-insensitive …).
 *
 * What is not certain gets a choice with the best match preselected:
 * - which contact a card belongs to (same e-mail/phone/social, or a similar name)
 * - every connection: the company (ORG/TITLE) and every related name (X-ABRELATEDNAMES, RELATED)
 *   → which person/organisation, and which kind of connection
 * - a name or photo that would replace a different one (off by default)
 */

// ------------------------------------------------------------------ parsing

export type ImportCard = {
  card: CardModel
  uid?: string
  /** all notes (parseVCard keeps only the last one) */
  notes: string[]
  /** connections to people, from X-ABRELATEDNAMES and RELATED */
  related: { name: string; label?: string; uid?: string; type?: string }[]
  /** display name of the card */
  name: string
}

function decodeQuotedPrintable(v: string) {
  const bytes = v.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  try {
    return decodeURIComponent(escape(bytes))
  } catch {
    return bytes
  }
}

/** vCard 2.1 quoted-printable values (soft line breaks included) → plain text, so the parser reads them. */
function unfoldQuotedPrintable(text: string) {
  return text.replace(/^([^:\r\n]*ENCODING=QUOTED-PRINTABLE[^:\r\n]*):((?:[^\r\n]*=\r?\n)*[^\r\n]*)/gim, (_, head: string, value: string) => {
    const plain = decodeQuotedPrintable(value).replace(/\r?\n/g, '\\n')
    return `${head.replace(/;?ENCODING=QUOTED-PRINTABLE/i, '').replace(/;CHARSET=[^;:]*/i, '')}:${plain}`
  })
}

/** Split a file into its cards. */
export function splitCards(text: string): string[] {
  const out: string[] = []
  const re = /BEGIN:VCARD[\s\S]*?END:VCARD/gi
  for (const m of text.matchAll(re)) out.push(m[0])
  return out
}

const nameOfCard = (c: CardModel) =>
  c.kind === 'org' ? c.org : [c.name.givenName, c.name.additionalName, c.name.familyName].filter(Boolean).join(' ') || c.nickname || c.lists.email[0]?.value || 'Ohne Namen'

/** "Anna Muster (Partnerin, seit 2020)" as written by our own export → "Anna Muster" */
const stripDetails = (v: string) => v.replace(/\s*\([^)]*\)\s*$/, '').trim()

export function parseFile(text: string): ImportCard[] {
  const cards = splitCards(unfoldQuotedPrintable(text)).map((raw) => {
    const card = parseVCard(raw)
    const props = parseProps(raw)
    const uid = props.find((p) => p.name === 'UID')?.value.trim().replace(/^urn:uuid:/i, '') || undefined
    const notes = props.filter((p) => p.name === 'NOTE').map((p) => unesc(p.value).trim()).filter(Boolean)
    // Instagram as its own property (some exporters)
    for (const p of props) if (p.name === 'X-INSTAGRAM' && p.value.trim()) card.lists.social.push({ value: unesc(p.value).trim().replace(/^@/, ''), label: 'Instagram' })
    const related: ImportCard['related'] = card.related.map((r) => ({ name: stripDetails(r.value), label: r.label }))
    for (const p of props) if (p.name === 'RELATED') related.push(relatedOf(p))
    return { card, uid, notes, related: related.filter((r) => r.name || r.uid), name: nameOfCard(card) }
  })
  // RELATED;…:urn:uuid:… to another card of the same file (our own export): name it like that card
  const byUid = new Map(cards.filter((c) => c.uid).map((c) => [c.uid!, c.name]))
  for (const c of cards) for (const r of c.related) if (r.uid && !r.name) r.name = byUid.get(r.uid) ?? ''
  return cards
}

function relatedOf(p: Prop): ImportCard['related'][number] {
  const v = p.value.trim()
  const uid = /^urn:uuid:/i.test(v) ? v.replace(/^urn:uuid:/i, '') : undefined
  const label = p.params.LABEL?.[0]
  const type = (p.params.TYPE ?? []).find((t) => t !== 'pref')
  return { name: uid ? '' : stripDetails(unesc(v.replace(/^(text|mailto|tel):/i, ''))), label, uid, type }
}

// ------------------------------------------------------------------ matching

const normName = (s: string) =>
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

export type Candidate = { id: string; name: string; sub: string; score: number; why: string }

const NORM: Partial<Record<ListKey, (v: string) => string>> = {
  tel: (v) => v.replace(/[^\d]/g, '').replace(/^(00|0)/, '').slice(-9),
  email: (v) => v.trim().toLowerCase(),
  social: (v) => v.trim().toLowerCase().replace(/^@/, ''),
}
const WHY: Partial<Record<ListKey, string>> = { tel: 'gleiche Telefonnummer', email: 'gleiche E-Mail', social: 'gleiches Social-Media-Profil' }

/** People (or organisations) that could be the contact of a card, best first. */
export function matchCard(doc: Y.Doc, c: ImportCard): Candidate[] {
  const kind = c.card.kind === 'org' ? KIND.org : KIND.person
  const keys = Object.keys(NORM) as ListKey[]
  const mine = new Map(keys.map((k) => [k, new Set(c.card.lists[k].map((e) => NORM[k]!(e.value)).filter((v) => v.length >= 3))]))
  const out: Candidate[] = []
  for (const [id, t] of liveThings(doc, kind)) {
    let score = 0
    let why = ''
    if (c.uid && c.uid === id) {
      score = 1
      why = 'gleiche ID'
    } else {
      for (const k of keys) {
        if (!mine.get(k)!.size) continue
        if (propsOf(t, k).some(([, p]) => mine.get(k)!.has(NORM[k]!(propValue(p))))) {
          score = 0.97
          why = WHY[k]!
          break
        }
      }
      const ns = nameScore(c.name, t)
      if (ns > score) {
        score = ns
        why = ns === 1 ? 'gleicher Name' : 'ähnlicher Name'
      } else if (score && ns > 0.8) score = Math.min(1, score + 0.02)
    }
    if (score >= 0.45) out.push({ id, name: displayName(t), sub: kind === KIND.person ? personSubInfo(doc, id, t, 'short') : '', score, why })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8)
}

/** People or organisations with a name like this one, best first. */
export function matchName(doc: Y.Doc, name: string, kind: string, exclude: string[] = []): Candidate[] {
  const out: Candidate[] = []
  for (const [id, t] of liveThings(doc, kind)) {
    if (exclude.includes(id)) continue
    const score = nameScore(name, t)
    if (score >= 0.45) out.push({ id, name: displayName(t), sub: kind === KIND.person ? personSubInfo(doc, id, t, 'short') : '', score, why: score === 1 ? 'gleicher Name' : 'ähnlicher Name' })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8)
}

/** sure enough to take it without asking */
export const SURE = 0.95
/** good enough to preselect */
export const LIKELY = 0.7

// ------------------------------------------------------------------ kinds of connection

/** Relation words (Apple writes English ones, people write German ones) → words in category labels. */
const RELATION_WORDS: [RegExp, string[], 'other' | 'sym'][] = [
  [/^(mother|father|parent|mutter|vater|eltern(teil)?|mama|papa)$/i, ['elternteil', 'eltern', 'mutter', 'vater'], 'other'],
  [/^(child|son|daughter|kind|sohn|tochter)$/i, ['kind', 'sohn', 'tochter'], 'other'],
  [/^(brother|sister|sibling|bruder|schwester|geschwister)$/i, ['geschwister', 'bruder', 'schwester'], 'sym'],
  [/^(spouse|partner|husband|wife|ehemann|ehefrau|partner:?in|freund:?in)$/i, ['partner', 'verheiratet', 'ehe', 'zusammen'], 'sym'],
  [/^(friend|freund|freundin)$/i, ['freund', 'befreundet'], 'sym'],
  [/^(manager|chef|chefin|vorgesetzte?r?)$/i, ['chef', 'vorgesetzt', 'leitet', 'manager'], 'other'],
  [/^(assistant|assistent|assistentin)$/i, ['assistent'], 'other'],
  [/^(cousin|cousine|aunt|uncle|tante|onkel|grand.*|oma|opa|großeltern.*|verwandte?r?)$/i, ['verwandt', 'familie', 'cousin', 'tante', 'onkel', 'großeltern'], 'sym'],
]
const SYMMETRIC = new Set(['knows', 'sibling'])

/** Apple's relation labels in German, for showing them */
const RELATION_DE: Record<string, string> = {
  mother: 'Mutter',
  father: 'Vater',
  parent: 'Elternteil',
  brother: 'Bruder',
  sister: 'Schwester',
  child: 'Kind',
  son: 'Sohn',
  daughter: 'Tochter',
  spouse: 'Ehepartner:in',
  husband: 'Ehemann',
  wife: 'Ehefrau',
  partner: 'Partner:in',
  friend: 'Freund:in',
  manager: 'Vorgesetzte:r',
  assistant: 'Assistent:in',
}

export type Conn = {
  key: string
  /** the name as it is in the vCard */
  name: string
  /** what the vCard says about it (label, position) */
  detail: string
  kind: 'person' | 'org'
  candidates: Candidate[]
  /** thing id, 'new' or 'skip' */
  choice: string
  category: string
  /** seen from the contact: out = contact → other, in = other → contact */
  dir: 'out' | 'in' | 'both'
  role?: string
  /** a card in the same file (RELATED with its UID): "new" means the contact made from that card */
  fileUid?: string
}

function categoryForLabel(doc: Y.Doc, label: string | undefined, type?: string): { category: string; dir: Conn['dir'] } {
  const cats = liveCategories(doc, 'person').filter((c) => !c.target || c.target === 'person')
  const fallback = { category: cats.find((c) => c.id === 'knows')?.id ?? cats[0]?.id ?? 'knows', dir: 'both' as const }
  let l = (label ?? '').trim()
  // our own export writes the category's label, with ← when the connection points at the contact
  const back = l.startsWith('←')
  l = l.replace(/^←\s*/, '')
  const dirOf = (id: string, d: 'out' | 'in'): Conn['dir'] => (SYMMETRIC.has(id) ? 'both' : d)
  if (l) {
    const exact = cats.find((c) => c.label.toLowerCase() === l.toLowerCase())
    if (exact) return { category: exact.id, dir: dirOf(exact.id, back ? 'in' : 'out') }
    for (const [re, words, how] of RELATION_WORDS) {
      if (!re.test(l)) continue
      const c = cats.find((c) => words.some((w) => c.label.toLowerCase().includes(w))) ?? (words.includes('geschwister') ? cats.find((c) => c.id === 'sibling') : undefined)
      // "Mother: Anna" on Bob's card: Anna is the mother → Anna <category> Bob
      if (c) return { category: c.id, dir: how === 'sym' ? 'both' : dirOf(c.id, 'in') }
    }
    const partial = cats.find((c) => c.label.toLowerCase().includes(l.toLowerCase()))
    if (partial && l.length >= 4) return { category: partial.id, dir: dirOf(partial.id, 'in') }
  }
  if (type) {
    const byVcard = cats.find((c) => c.vcard === type)
    if (byVcard) return { category: byVcard.id, dir: dirOf(byVcard.id, 'out') }
  }
  return fallback
}

// ------------------------------------------------------------------ plan

export type FieldChange = {
  key: string
  /** what the row says, e.g. "Telefon (Mobil)" */
  title: string
  value: string
  /** sure → always; otherwise a checkbox */
  sure: boolean
  /** replaces this value (names) */
  replaces?: string
  entry?: Entry
}

export type Plan = {
  card: ImportCard
  /** contact id or 'new' (or 'skip' when importing a whole file) */
  target: string
  candidates: Candidate[]
  /** the target was certain (same id/e-mail/phone, or opened from that contact) */
  targetSure: boolean
  conns: Conn[]
  photo: boolean
}

export function planFor(doc: Y.Doc, card: ImportCard, fixedTarget?: string): Plan {
  const candidates = matchCard(doc, card)
  let target: string
  let targetSure: boolean
  if (fixedTarget) {
    target = fixedTarget
    targetSure = true
  } else {
    const [best, second] = candidates
    target = best && best.score >= LIKELY ? best.id : 'new'
    targetSure = !best || (best.score >= SURE && (!second || second.score < SURE))
    if (!best) target = 'new'
  }
  return { card, target, candidates, targetSure, conns: connsFor(doc, card, target), photo: !!card.card.photo }
}

/** The connections of a card, each with its best match (recomputed when the target changes). */
export function connsFor(doc: Y.Doc, c: ImportCard, target: string): Conn[] {
  const exclude = target !== 'new' && target !== 'skip' ? [target] : []
  const conns: Conn[] = []
  const pick = (cands: Candidate[]) => (cands[0] && cands[0].score >= LIKELY ? cands[0].id : 'new')
  /** surely this one, and already connected: nothing to ask (importing the same card again) */
  const known = (cands: Candidate[]) => !!exclude[0] && !!cands[0] && cands[0].score >= SURE && linksBetween(doc, exclude[0], cands[0].id).length > 0
  if (c.card.kind === 'person' && c.card.org) {
    const candidates = matchName(doc, c.card.org, KIND.org)
    const cats = liveCategories(doc, 'org')
    if (!known(candidates))
      conns.push({
        key: 'org',
        name: c.card.org,
        detail: 'Firma',
        kind: 'org',
        candidates,
        choice: pick(candidates),
        category: cats.find((x) => x.id === 'works-at')?.id ?? cats[0]?.id ?? 'works-at',
        dir: 'out',
        role: c.card.title || undefined,
      })
  }
  c.related.forEach((r, i) => {
    let candidates: Candidate[]
    if (r.uid && getThing(doc, r.uid) && !exclude.includes(r.uid)) {
      const t = getThing(doc, r.uid)!
      candidates = [{ id: r.uid, name: displayName(t), sub: personSubInfo(doc, r.uid, t, 'short'), score: 1, why: 'gleiche ID' }]
    } else candidates = r.name ? matchName(doc, r.name, KIND.person, exclude) : []
    if ((!r.name && !candidates.length) || known(candidates)) return
    const { category, dir } = categoryForLabel(doc, r.label, r.type)
    conns.push({
      key: `rel-${i}`,
      name: r.name || candidates[0].name,
      detail: ((l) => RELATION_DE[l.toLowerCase()] ?? l)((r.label ?? '').replace(/^←\s*/, '')) || 'Verbindung',
      kind: 'person',
      candidates,
      choice: pick(candidates),
      category,
      dir,
      fileUid: r.uid && !getThing(doc, r.uid) ? r.uid : undefined,
    })
  })
  return conns
}

const LIST_TITLES: Record<ListKey, string> = { tel: 'Telefon', email: 'E-Mail', url: 'Webseite', adr: 'Adresse', date: 'Datum', social: 'Social Media' }
const NAME_TITLES: Record<string, string> = { givenName: 'Vorname', familyName: 'Nachname', additionalName: 'Zweiter Vorname', prefix: 'Titel', suffix: 'Namenszusatz', nickname: 'Spitzname', name: 'Name' }

const listNorm: Record<ListKey, (v: string) => string> = {
  tel: (v) => v.replace(/[^\d]/g, '').replace(/^(00|0)/, '').slice(-9) || v.trim(),
  email: (v) => v.trim().toLowerCase(),
  url: (v) => v.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
  adr: (v) => v.toLowerCase().replace(/[\s,;]+/g, ' ').trim(),
  date: (v) => v.trim(),
  social: (v) => v.trim().toLowerCase().replace(/^@/, ''),
}

/** an address as one line, for showing and comparing */
const adrLine = (e: Entry) => {
  const [box, ext, street, city, region, zip, country] = e.value.split(';')
  return [box, ext, street, [zip, city].filter(Boolean).join(' '), region, country].filter(Boolean).join(', ')
}
function existingAdrLines(t: YThing) {
  return propsOf(t, 'adr').map(([, p]) => {
    const parts = ['extended', 'street', 'houseNumber', 'postalCode', 'locality', 'region', 'country'].map((k) => String(p.get(k) ?? ''))
    return listNorm.adr([propValue(p), ...parts].join(' '))
  })
}

/** What the card adds to the contact (nothing that is already there). */
export function fieldChanges(doc: Y.Doc, plan: Plan): FieldChange[] {
  const c = plan.card.card
  const t = plan.target !== 'new' && plan.target !== 'skip' ? getThing(doc, plan.target) : undefined
  const out: FieldChange[] = []
  const nameKeys: string[] = c.kind === 'org' ? ['name'] : [...NAME_KEYS, 'nickname']
  for (const k of nameKeys) {
    const v = (k === 'name' ? c.org : k === 'nickname' ? c.nickname : c.name[k as (typeof NAME_KEYS)[number]]).trim()
    if (!v) continue
    const have = t ? propsOf(t, k).map(([, p]) => propValue(p).trim()) : []
    if (have.some((h) => h.toLowerCase() === v.toLowerCase())) continue
    const current = have.find(Boolean)
    // a second nickname is just one more; another first or last name would replace it: ask
    if (current && k !== 'nickname') out.push({ key: k, title: NAME_TITLES[k], value: v, sure: false, replaces: current })
    else out.push({ key: k, title: NAME_TITLES[k], value: v, sure: true })
  }
  for (const key of LIST_KEYS) {
    const n = listNorm[key]
    const have = new Set(t ? (key === 'adr' ? existingAdrLines(t) : propsOf(t, key).map(([, p]) => n(propValue(p)))) : [])
    for (const e of c.lists[key]) {
      const shown = key === 'adr' ? adrLine(e) : e.value
      const k = n(key === 'adr' ? [shown, ...Object.values(e.parts ?? {})].join(' ') : e.value)
      if (key === 'adr' ? isSameAdr(have, e) : have.has(k)) continue
      have.add(k)
      out.push({ key, title: e.label ? `${LIST_TITLES[key]} (${e.label})` : LIST_TITLES[key], value: shown, sure: true, entry: e })
    }
  }
  // a person's position without a company: kept as a plain field, as before
  if (c.kind === 'person' && c.title && !c.org && !(t && propsOf(t, 'title').some(([, p]) => propValue(p).trim() === c.title))) out.push({ key: 'title', title: 'Position', value: c.title, sure: true })
  const notes = t ? propsOf(t, 'note').map(([, p]) => normName(propValue(p))) : []
  for (const note of plan.card.notes) if (!notes.some((h) => h.includes(normName(note)))) out.push({ key: 'note', title: 'Notiz', value: note, sure: true })
  return out
}

/** the same address: every word of it (without the country) is in an existing one */
function isSameAdr(have: Set<string>, e: Entry) {
  const p = e.parts
  const text = p && hasParts(p) ? [p.extended, p.street, p.houseNumber, p.postalCode, p.locality].filter(Boolean).join(' ') : adrLine(e)
  const words = listNorm.adr(text).split(' ').filter((w) => w.length > 1)
  return [...have].some((h) => words.length > 0 && words.every((w) => h.includes(w)))
}

/** whether the photo replaces a current one (then it's a choice, off by default) */
export const photoReplaces = (doc: Y.Doc, plan: Plan) => !!plan.card.card.photo && plan.target !== 'new' && !!currentPhoto(getThing(doc, plan.target))

/** Nothing to ask: the contact is certain, there are no connections and nothing would be replaced. */
export const isSure = (doc: Y.Doc, plan: Plan) => plan.targetSure && !plan.conns.length && fieldChanges(doc, plan).every((f) => f.sure) && !photoReplaces(doc, plan)

// ------------------------------------------------------------------ apply

export type Decisions = {
  /** keys of not-sure field changes that were ticked (`${key}|${value}`) */
  fields: Set<string>
  photo: boolean
}
export const changeKey = (f: FieldChange) => `${f.key}|${f.value}`

export type Applied = { id: string; created: boolean; fields: number; links: number; photo?: { blob: Blob } }

const splitFullName = (name: string) => {
  const [given, ...rest] = name.trim().split(/\s+/)
  return [{ key: 'givenName', value: given }, ...(rest.length ? [{ key: 'familyName', value: rest.join(' ') }] : [])]
}

/**
 * Apply plans: first every contact's fields (so contacts made from the file exist), then the
 * connections. Photos come back to be stored (async).
 */
export function applyPlans(doc: Y.Doc, user: string, plans: Plan[], ds: Decisions[]): Applied[] {
  const done: (Applied | null)[] = []
  const byFileUid = new Map<string, string>()
  doc.transact(() => {
    plans.forEach((p, i) => {
      const r = applyFields(doc, user, p, ds[i])
      done.push(r)
      if (r && p.card.uid) byFileUid.set(p.card.uid, r.id)
    })
    plans.forEach((p, i) => {
      const r = done[i]
      if (r) r.links = applyConns(doc, user, r.id, p.conns, byFileUid)
    })
  })
  return done.filter((r): r is Applied => !!r)
}

function applyFields(doc: Y.Doc, user: string, plan: Plan, d: Decisions): Applied | null {
  if (plan.target === 'skip') return null
  const changes = fieldChanges(doc, plan)
  let res: Applied | null = null
  doc.transact(() => {
    const created = plan.target === 'new'
    const id = created ? createThing(doc, user, plan.card.card.kind === 'org' ? KIND.org : KIND.person) : plan.target
    const t = getThing(doc, id)!
    let fields = 0
    for (const f of changes) {
      if (!f.sure && !d.fields.has(changeKey(f))) continue
      fields++
      if (f.replaces) setVal(doc, user, t, f.key, f.value)
      else if (f.key === 'note') addProp(doc, user, t, 'note', { value: f.value, text: true })
      else if (f.key === 'adr' && f.entry) {
        const parts = f.entry.parts && hasParts(f.entry.parts) ? f.entry.parts : undefined
        addProp(doc, user, t, 'adr', { value: parts ? '' : f.value, label: f.entry.label?.trim() || undefined, extra: (parts ?? {}) as Record<string, string> })
      } else addProp(doc, user, t, f.key, { value: f.value, label: f.entry?.label?.trim() || undefined })
    }
    const photo = plan.card.card.photo
    const wantPhoto = !!photo && (photoReplaces(doc, plan) ? d.photo : true)
    res = { id, created, fields, links: 0, photo: wantPhoto && photo ? { blob: new Blob([photo.data as BlobPart], { type: photo.mime }) } : undefined }
  })
  return res
}

function applyConns(doc: Y.Doc, user: string, id: string, conns: Conn[], byFileUid: Map<string, string>) {
  let links = 0
  doc.transact(() => {
    for (const c of conns) {
      if (c.choice === 'skip') continue
      const fromFile = c.choice === 'new' && c.fileUid ? byFileUid.get(c.fileUid) : undefined
      const other =
        fromFile ??
        (c.choice === 'new'
          ? createThing(doc, user, c.kind === 'org' ? KIND.org : KIND.person, c.kind === 'org' ? [{ key: 'name', value: c.name }] : splitFullName(c.name))
          : c.choice)
      if (other === id) continue
      const [from, to, dir]: [string, string, Direction] = c.dir === 'in' ? [other, id, 'ab'] : [id, other, c.dir === 'both' ? 'both' : 'ab']
      let link = linksBetween(doc, id, other).find((l) => l.category === c.category)
      if (!link) {
        addLink(doc, user, from, to, c.category, dir)
        link = linksBetween(doc, id, other).find((l) => l.category === c.category)
        links++
      }
      if (c.role && link && !val(link.t, 'role').trim()) setVal(doc, user, link.t, 'role', c.role)
    }
  })
  return links
}

/** Default decisions: only what is sure. */
export const defaultDecisions = (): Decisions => ({ fields: new Set(), photo: false })


// ------------------------------------------------------------------ running it

export type ImportRequest = { plans: Plan[]; cards: ImportCard[]; fixedTarget?: string }

/** Read a file into plans. With a contact: the card that fits it best (a file can hold several). */
export function prepareImport(doc: Y.Doc, text: string, fixedTarget?: string): ImportRequest | string {
  const cards = parseFile(text)
  if (!cards.length) return 'Keine vCard in der Datei gefunden.'
  if (fixedTarget) {
    const score = (c: ImportCard) => matchCard(doc, c).find((x) => x.id === fixedTarget)?.score ?? 0
    const best = cards.length === 1 ? cards[0] : [...cards].sort((a, b) => score(b) - score(a))[0]
    return { cards, fixedTarget, plans: [planFor(doc, best, fixedTarget)] }
  }
  return { cards, plans: cards.map((c) => planFor(doc, c)) }
}

export const decisionsFor = (doc: Y.Doc, p: Plan): Decisions => ({ fields: new Set(), photo: !photoReplaces(doc, p) })

/** Apply plans, then store their photos. Returns a short summary. */
export async function runImport(doc: Y.Doc, user: string, plans: Plan[], decisions: Decisions[]): Promise<string> {
  const done = applyPlans(doc, user, plans, decisions)
  let photos = 0
  for (const r of done) {
    if (!r.photo) continue
    try {
      const id = uid()
      await storePhoto(id, await resizePhoto(r.photo.blob))
      addPhoto(doc, user, getThing(doc, r.id)!, id)
      photos++
    } catch {
      /* an unreadable photo is skipped */
    }
  }
  const created = done.filter((r) => r.created).length
  const fields = done.reduce((n, r) => n + r.fields, 0)
  const links = done.reduce((n, r) => n + r.links, 0)
  const parts = [
    created && `${created} neu angelegt`,
    fields && `${fields} ${fields === 1 ? 'Feld' : 'Felder'}`,
    links && `${links} ${links === 1 ? 'Verbindung' : 'Verbindungen'}`,
    photos && `${photos} ${photos === 1 ? 'Foto' : 'Fotos'}`,
  ].filter(Boolean)
  return fields || links || photos || created ? `Aus vCard übernommen: ${parts.join(', ')}` : 'Die vCard enthält nichts Neues.'
}

/**
 * Read the file and import right away when nothing is uncertain; otherwise hand back the request
 * for the dialog.
 */
export async function startImport(doc: Y.Doc, user: string, file: File, fixedTarget?: string): Promise<{ message?: string; request?: ImportRequest }> {
  const req = prepareImport(doc, await file.text(), fixedTarget)
  if (typeof req === 'string') return { message: req }
  if (req.plans.every((p) => isSure(doc, p))) return { message: await runImport(doc, user, req.plans, req.plans.map((p) => decisionsFor(doc, p))) }
  return { request: req }
}

