/**
 * Which fields each kind of thing offers – purely a frontend decision. The storage accepts any
 * property key, so adding a field here needs no migration.
 */

export type FieldDef = {
  key: string
  label: string
  input: 'text' | 'tel' | 'email' | 'url' | 'date' | 'note'
  /** label suggestions (free text, the user may type anything); undefined = no label */
  labels?: string[]
  /** suggest only `labels`, not the labels typed elsewhere in the address book */
  ownLabelsOnly?: boolean
  placeholder?: string
  vcard?: string
}

export const SOCIAL_SERVICES = [
  'Instagram', 'Threads', 'TikTok', 'Snapchat', 'X', 'Bluesky', 'Mastodon', 'Facebook', 'LinkedIn',
  'YouTube', 'Twitch', 'Discord', 'Telegram', 'Signal', 'WhatsApp', 'GitHub',
]

const HOME_WORK = ['Privat', 'Arbeit', 'Sonstige']

export const PERSON_FIELDS: Record<string, FieldDef> = {
  givenName: { key: 'givenName', label: 'Vorname', input: 'text' },
  familyName: { key: 'familyName', label: 'Nachname', input: 'text' },
  additionalName: { key: 'additionalName', label: 'Zweiter Vorname', input: 'text' },
  nickname: { key: 'nickname', label: 'Spitzname', input: 'text' },
  prefix: { key: 'prefix', label: 'Titel', input: 'text', placeholder: 'Dr.' },
  suffix: { key: 'suffix', label: 'Namenszusatz', input: 'text', placeholder: 'jun.' },
  org: { key: 'org', label: 'Firma', input: 'text' },
  title: { key: 'title', label: 'Position', input: 'text' },
  social: { key: 'social', label: 'Social Media', input: 'text', labels: SOCIAL_SERVICES, placeholder: 'Benutzername' },
  tel: { key: 'tel', label: 'Telefon', input: 'tel', labels: ['Mobil', ...HOME_WORK] },
  email: { key: 'email', label: 'E-Mail', input: 'email', labels: HOME_WORK },
  url: { key: 'url', label: 'Webseite', input: 'url', labels: [...HOME_WORK.slice(0, 2), 'Blog', 'Sonstige'], placeholder: 'https://' },
  adr: { key: 'adr', label: 'Adresse', input: 'text', labels: ['Lived', 'Work', 'Born', 'Grew-Up'], ownLabelsOnly: true, placeholder: 'Straße, PLZ Ort' },
  date: { key: 'date', label: 'Datum', input: 'date', labels: ['Geburtstag', 'Jahrestag', 'Hochzeitstag', 'Todestag'] },
  note: { key: 'note', label: 'Notiz', input: 'note' },
}

/** Name rows at the top of a person card, in this order. */
export const PERSON_NAME_KEYS = ['prefix', 'givenName', 'additionalName', 'familyName', 'suffix', 'nickname']
export const PERSON_NAME_ALWAYS = ['givenName', 'familyName', 'nickname']
/** Labelled list sections, in this order; social is always visible. */
export const PERSON_LIST_KEYS = ['social', 'tel', 'email', 'url', 'adr', 'date', 'org', 'title']
export const PERSON_LIST_ALWAYS = ['social']
/**
 * Company/position (vCard ORG/TITLE) are no longer offered: people are linked to organisations
 * instead ("arbeitet bei", "Mitglied bei" …). Old values stay visible while they are filled.
 */
export const PERSON_LEGACY_KEYS = ['org', 'title']
/** Offered under "Feld hinzufügen" (organisations are added under "Experience"). */
export const PERSON_ADDABLE = ['tel', 'email', 'social', 'url', 'adr', 'date', 'nickname', 'additionalName', 'prefix', 'suffix', 'note']

export const ORG_FIELDS: Record<string, FieldDef> = {
  name: { key: 'name', label: 'Name', input: 'text', placeholder: 'Name der Organisation' },
  url: { key: 'url', label: 'Webseite', input: 'url', labels: ['Webseite', 'Social Media', 'Sonstige'], placeholder: 'https://' },
  tel: { key: 'tel', label: 'Telefon', input: 'tel', labels: ['Arbeit', 'Mobil', 'Sonstige'] },
  email: { key: 'email', label: 'E-Mail', input: 'email', labels: ['Arbeit', 'Sonstige'] },
  adr: { key: 'adr', label: 'Adresse', input: 'text', labels: ['Arbeit', 'Sonstige'], placeholder: 'Straße, PLZ Ort' },
  note: { key: 'note', label: 'Notiz', input: 'note' },
}
/** Labelled list sections of an organisation, in this order (phone etc. also come from the iPhone). */
export const ORG_LIST_KEYS = ['url', 'tel', 'email', 'adr']
export const ORG_ADDABLE = ['name', 'url', 'tel', 'email', 'adr', 'note']

export const fieldsFor = (kind: string) => (kind === 'org' ? ORG_FIELDS : PERSON_FIELDS)
