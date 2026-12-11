import * as Y from 'yjs'

/**
 * Data model (schema v2): one Y.Doc per address book.
 *
 * Merge rules (Yjs):
 * - Every person field is a list of entries (Y.Map<entryId, Y.Map>). Concurrent adds never collide,
 *   and merging two people simply unions their entries – nothing is ever silently dropped.
 * - Values inside an entry are last-writer-wins per key.
 * - Notes are Y.Text → character-level merge.
 * - Deletes of people, connections, relations and categories are soft (deletedAt), so a concurrent
 *   edit is never lost.
 *
 * Field names follow vCard 4.0 (RFC 6350) where an equivalent exists.
 */

export const SCHEMA_VERSION = 2

export type FieldKey =
  | 'prefix'
  | 'givenName'
  | 'additionalName'
  | 'familyName'
  | 'suffix'
  | 'nickname'
  | 'org'
  | 'title'
  | 'bday'
  | 'tel'
  | 'email'
  | 'social'
  | 'url'
  | 'adr'

export type FieldDef = {
  key: FieldKey
  label: string
  /** label of the "add" row */
  addLabel: string
  vcard: string
  input: 'text' | 'tel' | 'email' | 'url' | 'date'
  /** selectable types; the first is the default */
  types?: { key: string; label: string }[]
  placeholder?: string
}

export const SOCIAL_SERVICES = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'threads', label: 'Threads' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'snapchat', label: 'Snapchat' },
  { key: 'x', label: 'X' },
  { key: 'bluesky', label: 'Bluesky' },
  { key: 'mastodon', label: 'Mastodon' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'twitch', label: 'Twitch' },
  { key: 'discord', label: 'Discord' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'signal', label: 'Signal' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'github', label: 'GitHub' },
  { key: 'other', label: 'Andere' },
]

const HOME_WORK = [
  { key: 'home', label: 'Privat' },
  { key: 'work', label: 'Arbeit' },
  { key: 'other', label: 'Andere' },
]

export const FIELDS: Record<FieldKey, FieldDef> = {
  prefix: { key: 'prefix', label: 'Titel', addLabel: 'Titel', vcard: 'N', input: 'text', placeholder: 'Dr.' },
  givenName: { key: 'givenName', label: 'Vorname', addLabel: 'Vorname', vcard: 'N', input: 'text' },
  additionalName: { key: 'additionalName', label: 'Zweiter Vorname', addLabel: 'Zweiter Vorname', vcard: 'N', input: 'text' },
  familyName: { key: 'familyName', label: 'Nachname', addLabel: 'Nachname', vcard: 'N', input: 'text' },
  suffix: { key: 'suffix', label: 'Namenszusatz', addLabel: 'Namenszusatz', vcard: 'N', input: 'text', placeholder: 'jun.' },
  nickname: { key: 'nickname', label: 'Spitzname', addLabel: 'Spitzname', vcard: 'NICKNAME', input: 'text' },
  org: { key: 'org', label: 'Firma', addLabel: 'Firma', vcard: 'ORG', input: 'text' },
  title: { key: 'title', label: 'Position', addLabel: 'Position', vcard: 'TITLE', input: 'text' },
  bday: { key: 'bday', label: 'Geburtstag', addLabel: 'Geburtstag', vcard: 'BDAY', input: 'date' },
  tel: {
    key: 'tel',
    label: 'Telefon',
    addLabel: 'Telefon',
    vcard: 'TEL',
    input: 'tel',
    types: [{ key: 'cell', label: 'Mobil' }, ...HOME_WORK],
    placeholder: 'Telefon',
  },
  email: { key: 'email', label: 'E-Mail', addLabel: 'E-Mail', vcard: 'EMAIL', input: 'email', types: HOME_WORK, placeholder: 'E-Mail' },
  social: {
    key: 'social',
    label: 'Profil',
    addLabel: 'Social-Media-Profil',
    vcard: 'X-SOCIALPROFILE',
    input: 'text',
    types: SOCIAL_SERVICES,
    placeholder: 'Benutzername',
  },
  url: { key: 'url', label: 'Webseite', addLabel: 'Webseite', vcard: 'URL', input: 'url', types: HOME_WORK, placeholder: 'https://' },
  adr: { key: 'adr', label: 'Adresse', addLabel: 'Adresse', vcard: 'ADR', input: 'text', types: HOME_WORK, placeholder: 'Straße, PLZ Ort' },
}

/** Fields in the name block at the top of the card (Apple style). */
export const NAME_FIELDS: FieldKey[] = ['prefix', 'givenName', 'additionalName', 'familyName', 'suffix', 'nickname', 'org', 'title']
/** Always shown in the name block, even when empty. */
export const NAME_FIELDS_ALWAYS: FieldKey[] = ['givenName', 'familyName', 'org']
/** List sections below the name block. */
export const LIST_FIELDS: FieldKey[] = ['tel', 'email', 'social', 'url', 'adr', 'bday']

export const typeLabel = (field: FieldKey, type?: string) =>
  FIELDS[field].types?.find((t) => t.key === type)?.label ?? type ?? ''

/** Default categories. Labels are written one-directionally: "A <label> B". */
export const DEFAULT_CATEGORIES = [
  { id: 'knows', label: 'kennt', color: '#64748b', vcard: 'acquaintance' },
  { id: 'sibling', label: 'ist Geschwister von', color: '#16a34a', vcard: 'sibling' },
]

/** Categories created by the migration from schema v1 (vCard RELATED types). */
export const LEGACY_CATEGORIES: Record<string, { label: string; color: string; vcard: string }> = {
  friend: { label: 'ist befreundet mit', color: '#2563eb', vcard: 'friend' },
  acquaintance: { label: 'kennt', color: '#64748b', vcard: 'acquaintance' },
  colleague: { label: 'ist Kolleg:in von', color: '#d97706', vcard: 'colleague' },
  'co-worker': { label: 'arbeitet zusammen mit', color: '#ea580c', vcard: 'co-worker' },
  sweetheart: { label: 'ist zusammen mit', color: '#db2777', vcard: 'sweetheart' },
  spouse: { label: 'ist verheiratet mit', color: '#be185d', vcard: 'spouse' },
  kin: { label: 'ist verwandt mit', color: '#15803d', vcard: 'kin' },
  sibling: { label: 'ist Geschwister von', color: '#16a34a', vcard: 'sibling' },
  parent: { label: 'ist Elternteil von', color: '#166534', vcard: 'parent' },
  neighbor: { label: 'ist Nachbar:in von', color: '#0891b2', vcard: 'neighbor' },
  'co-resident': { label: 'wohnt zusammen mit', color: '#0e7490', vcard: 'co-resident' },
  met: { label: 'hat getroffen', color: '#94a3b8', vcard: 'met' },
}

export const PALETTE = ['#64748b', '#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#ca8a04', '#0d9488']

/** Direction of a relation, relative to the connection's a/b. */
export type Direction = 'ab' | 'ba' | 'both'

export type YEntry = Y.Map<unknown>
export type YPerson = Y.Map<unknown>
export type YConnection = Y.Map<unknown>
export type YRelation = Y.Map<unknown>
export type YCategory = Y.Map<unknown>

export function getRoots(doc: Y.Doc) {
  return {
    meta: doc.getMap<unknown>('meta'),
    /** personId → person */
    persons: doc.getMap<YPerson>('persons'),
    /** connectionId → connection (a, b, relations) */
    connections: doc.getMap<YConnection>('connections'),
    /** categoryId → category (label, color) – shared by the whole address book */
    categories: doc.getMap<YCategory>('categories'),
    /** personId → true: core members, pulled to the centre of the graph */
    core: doc.getMap<boolean>('coreMembers'),
  }
}
