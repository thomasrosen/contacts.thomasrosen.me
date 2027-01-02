import type * as Y from 'yjs'
import { addressText, norm, textParts } from './address'
import { areasOfFile, type Media } from './media'
import type { Booked, Booking } from './booking'
import { mayWrite } from './areas/rights'
import { intoAreas } from './areas/route'
import { addProp, areasOf, createThing, displayName, getThing, kindOf, liveThings, memoDoc, propById, propsOf, propValue, removeProp, resolveWho } from './ops'
import { addAddress, addressesAt, houseOf, orgAddress, whereIs } from './places'
import { KIND } from './schema'
import { addSource, sourcesOf } from './sources'
import { fold } from './text'

/*
 * The shop on a receipt is an organisation of the address book: found there, else made new. What the
 * receipt says about it (address, phone, mail, tax number) is kept with the organisation, each with the
 * receipt as its source, and the booking only says which organisation it was and at which of its addresses.
 *
 * The same shop must never be there twice, and two shops must never become one. So the address counts
 * most, but only together with something else: in a shopping centre many are at the same one.
 */

/** What a receipt says about whom it is from. */
export type Seller = { name?: string; address?: string; tel?: string; email?: string; taxNo?: string }

/** The organisation or person by now, if it is still there. */
export const live = (doc: Y.Doc, id: string | undefined, kind: string) => {
  const now = id && resolveWho(doc, id), t = now ? getThing(doc, now) : undefined
  return t && kindOf(t) === kind && !t.get('deletedAt') ? now : undefined
}

// ---------------------------------------------------------------- the same name, number, house

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^(gmbh|ag|kg|ohg|eg|ev|e|v|k|co|mbh|ug|se)$/.test(w))
const plain = (s: string) => words(s).join(' ')
/** How much of two names is the same, 0 to 1, by pairs of letters: what was read badly differs in a few of them. */
function likeness(a: string, b: string) {
  const pairs = (s: string) => [...s].slice(1).map((c, i) => s[i] + c), left = pairs(b), n = a.length + b.length - 2
  return n > 0 ? (2 * pairs(a).filter((p) => left.includes(p) && left.splice(left.indexOf(p), 1)).length) / n : 0
}
/** "Mustermarkt Nord GmbH" and "Mustermarkt", "Mustermarkt" and "Mustermerkt" */
function alike(a: string, b: string) {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length)
  return (short.join('').length > 2 && short.every((w) => long.includes(w))) || likeness(plain(a), plain(b)) >= 0.7
}
const digits = (s: string) => s.replace(/\D/g, '').replace(/^(00|0)/, '')
const phone = (s: string) => (digits(s).length > 5 ? digits(s).slice(-8) : '')
const mail = (s: string) => s.trim().toLowerCase()
const tax = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()
/** Certainly two tax numbers, not one of which a digit was read badly. */
const otherTax = (a: string, b: string) => a.length !== b.length || [...a].filter((c, i) => c !== b[i]).length > 2

const houseIn = (address: string | undefined) => {
  const parts = address ? textParts(address) : undefined
  return parts && houseOf(parts)
}
/** The address of an organisation in that house. */
const entryAt = (doc: Y.Doc, org: string, house: string) => propsOf(getThing(doc, org), 'adr').find(([, p]) => houseOf(whereIs(doc, p).parts) === house)?.[0]

/** Organisations by their phone numbers, mail addresses and tax numbers. */
const reached = (doc: Y.Doc) =>
  memoDoc(doc, 'orgsReached', { keys: ['tel', 'email', 'taxNo'] }, () => {
    const out = new Map<string, string>()
    for (const [id, t] of liveThings(doc, KIND.org))
      for (const [key, by] of [['tel', phone], ['email', mail], ['taxNo', tax]] as const) for (const [, p] of propsOf(t, key)) if (by(propValue(p))) out.set(`${key}:${by(propValue(p))}`, id)
    return out
  })

// ---------------------------------------------------------------- found

/** The organisation a receipt is from, if it is in the address book. `known`: the bookings there are, in which somebody may have corrected it. */
export function findSeller(doc: Y.Doc, s: Seller, known: Booked[] = []): string | undefined {
  const house = houseIn(s.address), there = house ? [...new Set(addressesAt(doc, { parts: textParts(s.address!)! }).flatMap((e) => (kindOf(e.t) === KIND.org ? [e.id] : [])))] : []
  const called = (id: string) => displayName(getThing(doc, id)), by = reached(doc), name = s.name ?? ''
  // the same words on another receipt
  if (name)
    for (const { b } of known) {
      const id = fold(b.shop ?? '') === fold(name) ? live(doc, b.to, KIND.org) : undefined
      if (id && (!house || there.includes(id))) return id
    }
  // made of such a receipt once, and called something else since
  const made = name ? live(doc, idOf(name, house ?? norm(s.address ?? '')), KIND.org) : undefined
  if (made) return made
  const named = there.filter((id) => name && alike(called(id), name))
  if (named.length) return named[0]
  const reach = (s.email && by.get(`email:${mail(s.email)}`)) || (s.tel && by.get(`tel:${phone(s.tel)}`)) || undefined, payer = (s.taxNo && by.get(`taxNo:${tax(s.taxNo)}`)) || undefined
  if (reach) return reach
  // one firm can have shops with different names
  if (payer && (!name || there.includes(payer) || alike(called(payer), name))) return payer
  if (!name) return there.length === 1 ? there[0] : undefined
  const same = liveThings(doc, KIND.org).filter(([, t]) => {
    const no = propsOf(t, 'taxNo').map(([, p]) => tax(propValue(p)))
    return plain(displayName(t)) === plain(name) && !(s.taxNo && no.length && no.every((x) => otherTax(x, tax(s.taxNo!))))
  })
  return same.length === 1 ? same[0][0] : undefined
}

/** Two devices that read receipts of the same shop make the same organisation of it. */
function idOf(name: string, house: string) {
  const hash = (seed: number) => [...`${plain(name) || fold(name)}|${house}`].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0, seed).toString(36)
  return `s9${hash(2166136261)}${hash(3339675911)}`.slice(0, 16)
}

// ---------------------------------------------------------------- put there

/** Nobody entered it: shown with a sign until somebody changes it or says that it is right (AutoMark.tsx). */
const AUTO = { auto: '1' }

/** Adds to an organisation what is missing there: its address, and a phone number, mail address and tax number where it has none. */
function tell(doc: Y.Doc, user: string, org: string, s: Seller, m: Media | undefined) {
  const t = getThing(doc, org)!, house = houseIn(s.address), all = propsOf(t, 'adr')
  const said = (id: string | undefined) => {
    const p = id && m ? propById(t, id) : undefined
    if (p) addSource(doc, user, p, { media: m!.id })
  }
  if (s.address && (house ? !entryAt(doc, org, house) : !all.length)) {
    const parts = textParts(s.address) as Record<string, string> | undefined
    said(addAddress(doc, user, org, { ...parts, value: parts ? '' : s.address, ...AUTO }, all.length ? 'Filiale' : undefined))
  }
  for (const key of ['tel', 'email', 'taxNo'] as const) if (s[key] && !propsOf(t, key).length) said(addProp(doc, user, t, key, { value: s[key]!, extra: AUTO }))
}
const mayTell = (doc: Y.Doc, org: string) => areasOf(getThing(doc, org)).some((a) => mayWrite(doc, a))

/** Which organisation a receipt is from, and at which address. What is not there yet is made, but never again what somebody deleted. */
export function placeSeller(doc: Y.Doc, user: string, s: Seller, m: Media, known: Booked[] = []): Pick<Booking, 'to' | 'at'> {
  const found = findSeller(doc, s, known), house = houseIn(s.address), areas = areasOfFile(m).filter((a) => mayWrite(doc, a))
  let org = found
  if (org) {
    if (mayTell(doc, org)) tell(doc, user, org, s, m)
  } else {
    const parts = s.address ? textParts(s.address) : undefined, name = s.name || [parts?.street, parts?.houseNumber].filter(Boolean).join(' ')
    // a name alone can be anything
    if (!name || !(s.address || s.tel || s.email || s.taxNo) || !areas.length) return {}
    const id = idOf(name, house ?? norm(s.address ?? ''))
    if (getThing(doc, id)) return {}
    org = intoAreas(doc, areas, () => {
      createThing(doc, user, KIND.org, [{ key: 'name', value: name, extra: AUTO }], id)
      for (const [, p] of propsOf(getThing(doc, id), 'name')) addSource(doc, user, p, { media: m.id })
      tell(doc, user, id, s, m)
      return id
    })
  }
  return { to: org, at: house && entryAt(doc, org, house) }
}

/** Where it was: the address the booking names, else the one the organisation has. */
export function addressOf(doc: Y.Doc, b: Pick<Booking, 'to' | 'at'>) {
  const t = b.to ? getThing(doc, b.to) : undefined, said = t && b.at ? propById(t, b.at) : undefined
  return said && !said.get('deletedAt') ? said : orgAddress(t)
}

export function addressWords(doc: Y.Doc, b: Pick<Booking, 'to' | 'at'>): string {
  const p = addressOf(doc, b)
  return p ? addressText(propValue(p), whereIs(doc, p).parts) : ''
}

/**
 * Somebody says that it was another organisation: the address on the receipt goes along, if it is not there
 * yet. At the first one it goes when nothing but this receipt says it.
 */
export function moveAddress(doc: Y.Doc, user: string, from: Pick<Booking, 'to' | 'at'>, to: string, m: Media | undefined, known: Booked[]): string | undefined {
  const old = from.to ? getThing(doc, from.to) : undefined, p = old && from.at ? propById(old, from.at) : undefined, parts = p && whereIs(doc, p).parts, house = parts && houseOf(parts)
  if (!house || !mayTell(doc, to)) return undefined
  if (!entryAt(doc, to, house)) {
    const id = addAddress(doc, user, to, { ...(parts as Record<string, string>), value: '' }, propsOf(getThing(doc, to), 'adr').length ? 'Filiale' : undefined), now = id ? propById(getThing(doc, to)!, id) : undefined
    if (m && now) addSource(doc, user, now, { media: m.id })
  }
  const says = sourcesOf(p)
  if (m && says.length === 1 && says[0].media === m.id && !known.some((x) => x.m.id !== m.id && x.b.at === from.at) && mayTell(doc, from.to!)) removeProp(doc, user, old!, from.at!)
  return entryAt(doc, to, house)
}
