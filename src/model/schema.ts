import * as Y from 'yjs'

/**
 * Data model: one Y.Doc per address book.
 * Field names follow vCard 4.0 (RFC 6350) where a vCard equivalent exists,
 * so a vCard export is a straight mapping. Extra fields are allowed on top.
 *
 * Merge rules (Yjs):
 * - plain values in a Y.Map  → last writer wins, per field
 * - Y.Text                   → character-level merge
 * - multi-value lists        → Y.Map<entryId, Y.Map>, so concurrent adds never collide
 * - delete                   → soft delete (deletedAt), so a concurrent edit is never lost
 */

export const SCHEMA_VERSION = 1

/** vCard N components */
export const NAME_PARTS = [
  { key: 'nPrefix', label: 'Titel (Präfix)' },
  { key: 'nGiven', label: 'Vorname' },
  { key: 'nAdditional', label: 'Weitere Vornamen' },
  { key: 'nFamily', label: 'Nachname' },
  { key: 'nSuffix', label: 'Suffix' },
] as const

/** Single-value vCard properties stored as plain strings (LWW per field). */
export const SIMPLE_FIELDS = [
  { key: 'nickname', label: 'Spitzname', vcard: 'NICKNAME', type: 'text' },
  { key: 'bday', label: 'Geburtstag', vcard: 'BDAY', type: 'date' },
  { key: 'org', label: 'Organisation', vcard: 'ORG', type: 'text' },
  { key: 'title', label: 'Position', vcard: 'TITLE', type: 'text' },
] as const

/** Multi-value vCard properties. */
export const MULTI_FIELDS = {
  email: { label: 'E-Mail', vcard: 'EMAIL', types: ['home', 'work', 'other'], inputType: 'email' },
  tel: { label: 'Telefon', vcard: 'TEL', types: ['cell', 'home', 'work', 'other'], inputType: 'tel' },
  url: { label: 'Webseite', vcard: 'URL', types: ['home', 'work', 'social', 'other'], inputType: 'url' },
  adr: { label: 'Adresse', vcard: 'ADR', types: ['home', 'work', 'other'], inputType: 'text' },
} as const
export type MultiFieldKey = keyof typeof MULTI_FIELDS

export const TYPE_LABELS: Record<string, string> = {
  home: 'Privat',
  work: 'Arbeit',
  cell: 'Mobil',
  social: 'Social',
  other: 'Sonstige',
}

/** vCard 4.0 RELATED types (RFC 6350 §6.6.6), used as connection types. */
export const RELATED_TYPES = [
  { key: 'friend', label: 'Befreundet', color: '#2563eb' },
  { key: 'acquaintance', label: 'Bekannt', color: '#64748b' },
  { key: 'colleague', label: 'Kolleg:innen', color: '#d97706' },
  { key: 'co-worker', label: 'Arbeiten zusammen', color: '#ea580c' },
  { key: 'sweetheart', label: 'Partner:innen', color: '#db2777' },
  { key: 'spouse', label: 'Verheiratet', color: '#be185d' },
  { key: 'kin', label: 'Familie', color: '#16a34a' },
  { key: 'sibling', label: 'Geschwister', color: '#15803d' },
  { key: 'parent', label: 'Elternteil/Kind', color: '#166534' },
  { key: 'neighbor', label: 'Nachbarn', color: '#0891b2' },
  { key: 'co-resident', label: 'Wohnen zusammen', color: '#0e7490' },
  { key: 'met', label: 'Mal getroffen', color: '#94a3b8' },
] as const
export const RELATED_BY_KEY = Object.fromEntries(RELATED_TYPES.map((t) => [t.key, t]))

export type YPerson = Y.Map<unknown>
export type YConnection = Y.Map<unknown>

export function getRoots(doc: Y.Doc) {
  return {
    meta: doc.getMap<unknown>('meta'),
    /** personId → person map */
    persons: doc.getMap<YPerson>('persons'),
    /** connectionId → connection map */
    connections: doc.getMap<YConnection>('connections'),
    /** personId → true: the core members, pulled to the centre of the graph */
    core: doc.getMap<boolean>('coreMembers'),
  }
}
