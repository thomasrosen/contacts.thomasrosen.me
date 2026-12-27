import { tr } from '../i18n'
import type * as Y from 'yjs'
import { parseProps, parseVCard, unesc, LIST_KEYS, NAME_KEYS, type CardModel, type Entry, type ListKey, type Prop } from './carddav'
import { hasParts, type AddressParts } from './address'
import {
  profileKey,
  profileOfProp,
  addLink,
  addProp,
  createThing,
  currentPhoto,
  displayName,
  getThing,
  kindOf,
  linksBetween,
  fittingCategories,
  type CategoryInfo,
  liveThings,
  personSubInfo,
  propsOf,
  propValue,
  setVal,
  val,
  detailVal,
  setDetail,
} from './ops'
import { KIND, type Direction, type YThing } from './schema'
import { addProfilePhoto } from './profilePhoto'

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
  c.kind === 'org' ? c.org : [c.name.givenName, c.name.additionalName, c.name.familyName].filter(Boolean).join(' ') || c.nickname || c.lists.email[0]?.value || tr('common.no-name')

/** "Anna Muster (Partnerin, seit 2020)" as written by our own export → "Anna Muster" */
const stripDetails = (v: string) => v.replace(/\s*\([^)]*\)\s*$/, '').trim()

export function parseFile(text: string): ImportCard[] {
  const cards = splitCards(unfoldQuotedPrintable(text)).map((raw) => {
    const card = parseVCard(raw)
    const props = parseProps(raw)
    const uid = props.find((p) => p.name === 'UID')?.value.trim().replace(OWN_URN, '') || undefined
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

/** how our own export writes IDs (vcard.ts) */
const OWN_URN = /^urn:(uuid|x-contacts):/i

function relatedOf(p: Prop): ImportCard['related'][number] {
  const v = p.value.trim()
  const uid = OWN_URN.test(v) ? v.replace(OWN_URN, '') : undefined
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

/** One thing that was compared between the card and a contact (shown when the percentage is tapped). */
export type Evidence = {
  label: string
  /** as in the vCard */
  card: string
  /** as in the contact */
  contact: string
  /** 0 … 1: how well it matches (identifiers are 0 or 1) */
  match: number
}
export type Candidate = { id: string; name: string; sub: string; score: number; evidence: Evidence[] }

const NORM: Partial<Record<ListKey, (v: string) => string>> = {
  tel: (v) => v.replace(/[^\d]/g, '').replace(/^(00|0)/, '').slice(-9),
  email: (v) => v.trim().toLowerCase(),
  social: (v) => v.trim().toLowerCase().replace(/^@/, ''),
}
const ID_LABELS: Partial<Record<ListKey, string>> = { email: tr('common.email'), tel: tr('common.phone'), social: tr('common.online-profile') }

const subOf = (doc: Y.Doc, id: string, t: YThing) => (kindOf(t) === KIND.person ? personSubInfo(doc, id, t, 'short') : tr('common.org'))

/**
 * People (or organisations) that could be the contact of a card, best first.
 *
 * Score: the same e-mail, phone number or social media profile says most (75 %), the name adds up
 * to 15 % and the share of matching identifiers 10 %; without a shared identifier the name alone
 * counts up to 90 %, less 15 % when both have e-mails/phones/profiles but none is the same.
 */
export function matchCard(doc: Y.Doc, c: ImportCard): Candidate[] {
  const kind = c.card.kind === 'org' ? KIND.org : KIND.person
  const keys = Object.keys(NORM) as ListKey[]
  const mine = new Map(keys.map((k) => [k, new Map(c.card.lists[k].map((e) => [k === 'social' ? profileKey(doc, e.label ?? '', e.value) : NORM[k]!(e.value), e.value] as const).filter(([v]) => v.length >= 3))]))
  const out: Candidate[] = []
  for (const [id, t] of liveThings(doc, kind)) {
    if (c.uid && c.uid === id) {
      out.push({ id, name: displayName(t), sub: subOf(doc, id, t), score: 1, evidence: [{ label: 'ID', card: c.uid, contact: id, match: 1 }] })
      continue
    }
    const ns = nameScore(c.name, t)
    const evidence: Evidence[] = [{ label: tr('common.name'), card: c.name, contact: displayName(t), match: ns }]
    let compared = 0
    let same = 0
    for (const k of keys) {
      const ours = mine.get(k)!
      const theirs = propsOf(t, k).map(([, p]) => (k === 'social' ? (profileOfProp(doc, p).user ?? '') : propValue(p)).trim()).filter(Boolean)
      if (!ours.size || !theirs.length) continue
      compared++
      const hit = theirs.find((v) => ours.has(NORM[k]!(v)))
      if (hit) same++
      evidence.push({ label: ID_LABELS[k]!, card: hit ? ours.get(NORM[k]!(hit))! : [...ours.values()].join(', '), contact: hit ?? theirs.join(', '), match: hit ? 1 : 0 })
    }
    const score = same ? Math.min(1, 0.75 + 0.15 * ns + 0.1 * (same / compared)) : Math.max(0, ns * 0.9 - (compared ? 0.15 : 0))
    if (score >= 0.45) out.push({ id, name: displayName(t), sub: subOf(doc, id, t), score, evidence })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 8)
}

/** People or organisations with a name like this one, best first (only the name can be compared). */
export function matchName(doc: Y.Doc, name: string, kind: string, exclude: string[] = []): Candidate[] {
  const out: Candidate[] = []
  for (const [id, t] of liveThings(doc, kind)) {
    if (exclude.includes(id)) continue
    const score = nameScore(name, t)
    if (score >= 0.45) out.push({ id, name: displayName(t), sub: subOf(doc, id, t), score, evidence: [{ label: tr('common.name'), card: name, contact: displayName(t), match: score }] })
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

/** Apple's relation labels in German, for showing them */
const RELATION_DE: Record<string, string> = {
  mother: tr('vcardImport.rel-mother'),
  father: tr('vcardImport.rel-father'),
  parent: tr('vcardImport.rel-parent'),
  brother: tr('vcardImport.rel-brother'),
  sister: tr('vcardImport.rel-sister'),
  child: tr('vcardImport.rel-child'),
  son: tr('vcardImport.rel-son'),
  daughter: tr('vcardImport.rel-daughter'),
  spouse: tr('vcardImport.rel-spouse'),
  husband: tr('vcardImport.rel-husband'),
  wife: tr('vcardImport.rel-wife'),
  partner: tr('vcardImport.rel-partner'),
  friend: tr('vcardImport.rel-friend'),
  manager: tr('vcardImport.rel-manager'),
  assistant: tr('vcardImport.rel-assistant'),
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
  /** seen from the contact: ab = contact → other, ba = other → contact */
  dir: Direction
  role?: string
  start?: string
  end?: string
  note?: string
  /** a card in the same file (RELATED with its UID): "new" means the contact made from that card */
  fileUid?: string
}

function categoryForLabel(doc: Y.Doc, label: string | undefined, type?: string): { category: string; dir: Conn['dir'] } {
  const cats = fittingCategories(doc, 'person', 'person')
  const fallback = { category: cats.find((c) => c.id === 'knows')?.id ?? cats[0]?.id ?? 'knows', dir: 'both' as const }
  let l = (label ?? '').trim()
  // our own export writes the category's label, with ← when the connection points at the contact
  const back = l.startsWith('←')
  l = l.replace(/^←\s*/, '')
  const dirOf = (c: CategoryInfo, d: 'ab' | 'ba'): Direction => (c.directed ? d : 'both')
  const lower = (s: string) => s.toLowerCase()
  if (l) {
    const exact = cats.find((c) => lower(c.label) === lower(l) || lower(c.labelPast) === lower(l))
    if (exact) return { category: exact.id, dir: dirOf(exact, back ? 'ba' : 'ab') }
    for (const [re, words, how] of RELATION_WORDS) {
      if (!re.test(l)) continue
      const has = (s: string) => !!s && words.some((w) => lower(s).includes(w))
      // "Mother: Anna" on Bob's card: Anna is the mother → Anna <category> Bob
      const c = cats.find((c) => has(c.label)) ?? (words.includes('geschwister') ? cats.find((c) => c.id === 'sibling') : undefined)
      if (c) return { category: c.id, dir: how === 'sym' ? 'both' : dirOf(c, 'ba') }
    }
    const partial = cats.find((c) => lower(c.label).includes(lower(l)))
    if (partial && l.length >= 4) return { category: partial.id, dir: dirOf(partial, 'ba') }
  }
  if (type) {
    const byVcard = cats.find((c) => c.vcard === type)
    if (byVcard) return { category: byVcard.id, dir: dirOf(byVcard, 'ab') }
  }
  return fallback
}

// ------------------------------------------------------------------ plan

/** One value the card adds, editable in the dialog before it is imported. */
export type FieldChange = {
  id: string
  key: string
  value: string
  label?: string
  /** take it over (a value that replaces another one starts off) */
  include: boolean
  /** replaces this value (first/last name …) instead of being one more */
  replaces?: string
  /** the address's parts; dropped when the address is edited by hand */
  parts?: AddressParts
  /** the value as it came from the vCard */
  original: string
}

export type Plan = {
  card: ImportCard
  /** contact id, 'new' or 'skip' */
  target: string
  candidates: Candidate[]
  /** the target was certain (same id/e-mail/phone, or chosen by hand) */
  targetSure: boolean
  fields: FieldChange[]
  conns: Conn[]
  /** take the photo over */
  photo: boolean
}

export function planFor(doc: Y.Doc, card: ImportCard, fixedTarget?: string): Plan {
  const candidates = matchCard(doc, card)
  let target = fixedTarget ?? 'new'
  let targetSure = !!fixedTarget
  if (!fixedTarget) {
    const [best, second] = candidates
    target = best && best.score >= LIKELY ? best.id : 'new'
    targetSure = !best || (best.score >= SURE && (!second || second.score < SURE))
  }
  return withTarget(doc, { card, target, candidates, targetSure, fields: [], conns: [], photo: false }, target, targetSure)
}

/** The plan for another contact: fields, connections and photo are worked out again. */
export function withTarget(doc: Y.Doc, plan: Plan, target: string, sure = true): Plan {
  const p = { ...plan, target, targetSure: sure }
  return { ...p, fields: fieldChanges(doc, p), conns: connsFor(doc, p.card, target), photo: !!p.card.card.photo && !photoReplaces(doc, p) }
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
    const cats = fittingCategories(doc, 'person', 'org')
    if (!known(candidates))
      conns.push({
        key: 'org',
        name: c.card.org,
        detail: tr('common.company'),
        kind: 'org',
        candidates,
        choice: pick(candidates),
        category: cats.find((x) => x.id === 'works-at')?.id ?? cats[0]?.id ?? 'works-at',
        dir: 'ab',
        role: c.card.title || undefined,
      })
  }
  c.related.forEach((r, i) => {
    let candidates: Candidate[]
    if (r.uid && getThing(doc, r.uid) && !exclude.includes(r.uid)) {
      const t = getThing(doc, r.uid)!
      candidates = [{ id: r.uid, name: displayName(t), sub: subOf(doc, r.uid, t), score: 1, evidence: [{ label: 'ID', card: r.uid, contact: r.uid, match: 1 }] }]
    } else candidates = r.name ? matchName(doc, r.name, KIND.person, exclude) : []
    if ((!r.name && !candidates.length) || known(candidates)) return
    const { category, dir } = categoryForLabel(doc, r.label, r.type)
    conns.push({
      key: `rel-${i}`,
      name: r.name || candidates[0].name,
      detail: ((l) => RELATION_DE[l.toLowerCase()] ?? l)((r.label ?? '').replace(/^←\s*/, '')) || tr('common.connection'),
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
export function fieldChanges(doc: Y.Doc, plan: Pick<Plan, 'card' | 'target'>): FieldChange[] {
  const c = plan.card.card
  const t = plan.target !== 'new' && plan.target !== 'skip' ? getThing(doc, plan.target) : undefined
  const out: FieldChange[] = []
  let n = 0
  const push = (f: Omit<FieldChange, 'id' | 'original' | 'include'> & { include?: boolean }) => out.push({ include: true, ...f, id: `f${n++}`, original: f.value })
  const nameKeys: string[] = c.kind === 'org' ? ['name'] : [...NAME_KEYS, 'nickname']
  for (const k of nameKeys) {
    const v = (k === 'name' ? c.org : k === 'nickname' ? c.nickname : c.name[k as (typeof NAME_KEYS)[number]]).trim()
    if (!v) continue
    const have = t ? propsOf(t, k).map(([, p]) => propValue(p).trim()) : []
    if (have.some((h) => h.toLowerCase() === v.toLowerCase())) continue
    const current = have.find(Boolean)
    // a second nickname is just one more; another first or last name would replace it: off at first
    if (current && k !== 'nickname') push({ key: k, value: v, replaces: current, include: false })
    else push({ key: k, value: v })
  }
  for (const key of LIST_KEYS) {
    // a profile is the same one as a name and as a link
    const norm = (v: string, label?: unknown) => (key === 'social' ? profileKey(doc, String(label ?? ''), v) : listNorm[key](v))
    const have = new Set(t ? (key === 'adr' ? existingAdrLines(t) : propsOf(t, key).map(([, p]) => norm(propValue(p), p.get('label')))) : [])
    for (const e of c.lists[key]) {
      if (key === 'adr' ? isSameAdr(have, e) : have.has(norm(e.value, e.label))) continue
      if (key === 'adr') {
        have.add(norm(adrLine(e)))
        push({ key, value: adrLine(e), label: e.label, parts: e.parts && hasParts(e.parts) ? e.parts : undefined })
      } else {
        have.add(norm(e.value, e.label))
        push({ key, value: e.value, label: e.label })
      }
    }
  }
  // a person's position without a company: kept as a plain field, as before
  if (c.kind === 'person' && c.title && !c.org && !(t && propsOf(t, 'title').some(([, p]) => propValue(p).trim() === c.title))) push({ key: 'title', value: c.title })
  const notes = t ? propsOf(t, 'note').map(([, p]) => normName(propValue(p))) : []
  for (const note of plan.card.notes) if (!notes.some((h) => h.includes(normName(note)))) push({ key: 'note', value: note })
  return out
}

/** the same address: every word of it (without the country) is in an existing one */
function isSameAdr(have: Set<string>, e: Entry) {
  const p = e.parts
  const text = p && hasParts(p) ? [p.extended, p.street, p.houseNumber, p.postalCode, p.locality].filter(Boolean).join(' ') : adrLine(e)
  const words = listNorm.adr(text).split(' ').filter((w) => w.length > 1)
  return [...have].some((h) => words.length > 0 && words.every((w) => h.includes(w)))
}

/** whether the photo replaces a current one (then it starts off; the old one stays in the photo list) */
export const photoReplaces = (doc: Y.Doc, plan: Pick<Plan, 'card' | 'target'>) => !!plan.card.card.photo && plan.target !== 'new' && !!currentPhoto(getThing(doc, plan.target))

// ------------------------------------------------------------------ apply

export type Applied = { id: string; created: boolean; fields: number; links: number; photo?: { blob: Blob } }

/** "Max Mustermann" → first and last name; a single word becomes the first name. */
export const splitFullName = (name: string) => {
  const [given, ...rest] = name.trim().split(/\s+/)
  return [{ key: 'givenName', value: given }, ...(rest.length ? [{ key: 'familyName', value: rest.join(' ') }] : [])]
}

/**
 * Apply plans: first every contact's fields (so contacts made from the file exist), then the
 * connections. Photos come back to be stored (async).
 */
export function applyPlans(doc: Y.Doc, user: string, plans: Plan[]): Applied[] {
  const done: (Applied | null)[] = []
  const byFileUid = new Map<string, string>()
  doc.transact(() => {
    plans.forEach((p) => {
      const r = applyFields(doc, user, p)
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

function applyFields(doc: Y.Doc, user: string, plan: Plan): Applied | null {
  if (plan.target === 'skip') return null
  let res: Applied | null = null
  doc.transact(() => {
    const created = plan.target === 'new'
    const id = created ? createThing(doc, user, plan.card.card.kind === 'org' ? KIND.org : KIND.person) : plan.target
    const t = getThing(doc, id)!
    let fields = 0
    for (const f of plan.fields) {
      const value = f.value.trim()
      if (!f.include || !value) continue
      fields++
      const label = f.label?.trim() || undefined
      if (f.replaces) setVal(doc, user, t, f.key, value)
      else if (f.key === 'note') addProp(doc, user, t, 'note', { value, text: true })
      else if (f.key === 'adr') {
        // an address edited by hand is its text; untouched, its parts (the app formats them)
        const parts = f.parts && value === f.original ? f.parts : undefined
        addProp(doc, user, t, 'adr', { value: parts ? '' : value, label, extra: (parts ?? {}) as Record<string, string> })
      } else addProp(doc, user, t, f.key, { value, label })
    }
    const photo = plan.card.card.photo
    res = { id, created, fields, links: 0, photo: plan.photo && photo ? { blob: new Blob([photo.data as BlobPart], { type: photo.mime }) } : undefined }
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
      const [from, to, dir]: [string, string, Direction] = c.dir === 'ba' ? [other, id, 'ab'] : [id, other, c.dir]
      let link = linksBetween(doc, id, other).find((l) => l.category === c.category)
      if (!link) {
        addLink(doc, user, from, to, c.category, dir)
        link = linksBetween(doc, id, other).find((l) => l.category === c.category)
        links++
      }
      if (!link) continue
      for (const k of ['role', 'start', 'end'] as const) if (c[k]?.trim() && !detailVal(link.t, k).trim()) setDetail(doc, user, link.t, k, c[k]!.trim())
      if (c.note?.trim() && !val(link.t, 'note').trim()) setVal(doc, user, link.t, 'note', c.note.trim())
    }
  })
  return links
}

// ------------------------------------------------------------------ running it

export type ImportRequest = { plans: Plan[]; cards: ImportCard[] }

/** Read a file: every card with its best match. */
export function prepareImport(doc: Y.Doc, text: string): ImportRequest | string {
  const cards = parseFile(text)
  if (!cards.length) return tr('vcardImport.no-vcard')
  return { cards, plans: cards.map((c) => planFor(doc, c)) }
}

/** The same for one or more dropped or chosen files, taken as one. */
export const readVCards = async (doc: Y.Doc, files: File[]) => prepareImport(doc, (await Promise.all(files.map((f) => f.text()))).join('\n'))

/** Cards of a file, the one most like a contact first. */
export function cardsByMatch(doc: Y.Doc, cards: ImportCard[], id: string) {
  const matchOf = (c: ImportCard) => matchCard(doc, c).find((x) => x.id === id)
  return cards.map((c) => ({ c, match: matchOf(c) })).sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
}

/** Apply plans, then store their photos. Returns a short summary. */
export async function runImport(doc: Y.Doc, user: string, plans: Plan[]): Promise<string> {
  const done = applyPlans(doc, user, plans)
  let photos = 0
  for (const r of done) {
    if (!r.photo) continue
    try {
      await addProfilePhoto(doc, user, r.id, new File([r.photo.blob], `${displayName(getThing(doc, r.id))}.${r.photo.blob.type.split('/')[1] || 'jpg'}`, { type: r.photo.blob.type }), { select: !!currentPhoto(getThing(doc, r.id)) || undefined, found: true })
      photos++
    } catch {
      /* an unreadable photo is skipped */
    }
  }
  const created = done.filter((r) => r.created).length
  const fields = done.reduce((n, r) => n + r.fields, 0)
  const links = done.reduce((n, r) => n + r.links, 0)
  const parts = [
    created && tr('vcardImport.n-created', { created }),
    fields && tr('vcardImport.n-fields', { n: fields }),
    links && tr('vcardImport.n-connections', { n: links }),
    photos && tr('vcardImport.n-photos', { n: photos }),
  ].filter(Boolean)
  return parts.length ? tr('vcardImport.taken-over', { parts: parts.join(', ') }) : tr('vcardImport.nothing-new')
}
