import { tr } from '../i18n'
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
  /**
   * a new entry starts without a label (the suggestions are only offered). In name rows the
   * label is the small caption above the value; without one the caption is `label` ("Spitzname")
   */
  optionalLabel?: boolean
  placeholder?: string
  vcard?: string
}

/** Known service names, only to spell imported vCard types nicely ("instagram" → "Instagram"). */
export const SOCIAL_SERVICES = [
  'Instagram', 'Threads', 'TikTok', 'Snapchat', 'X', 'Bluesky', 'Mastodon', 'Facebook', 'LinkedIn',
  'YouTube', 'Twitch', 'Discord', 'Telegram', 'Signal', 'WhatsApp', 'GitHub',
]

const HOME_WORK = ['Privat', 'Arbeit', 'Sonstige']

export const PERSON_FIELDS: Record<string, FieldDef> = {
  givenName: { key: 'givenName', label: tr('common.first-name'), input: 'text' },
  familyName: { key: 'familyName', label: tr('common.last-name'), input: 'text' },
  additionalName: { key: 'additionalName', label: tr('field.middle-name'), input: 'text' },
  // the label says what kind of name it is ("Dragname", "Künstlername" …); empty = "Spitzname"
  nickname: { key: 'nickname', label: tr('common.nickname'), input: 'text', labels: ['Rufname', 'Künstlername', 'Dragname'], optionalLabel: true },
  prefix: { key: 'prefix', label: tr('field.name-prefix'), input: 'text', placeholder: tr('field.name-prefix-example') },
  suffix: { key: 'suffix', label: tr('field.name-suffix'), input: 'text', placeholder: 'jun.' },
  org: { key: 'org', label: tr('common.company'), input: 'text' },
  title: { key: 'title', label: tr('field.position'), input: 'text' },
  // online profiles: a username or a link; the label is one of the address book's templates (see SocialServicePicker)
  social: { key: 'social', label: tr('common.online-profile'), input: 'text', labels: [], placeholder: tr('common.username-or-link') },
  tel: { key: 'tel', label: tr('common.phone'), input: 'tel', labels: ['Mobil', ...HOME_WORK] },
  email: { key: 'email', label: tr('common.email'), input: 'email', labels: HOME_WORK },
  url: { key: 'url', label: tr('field.website'), input: 'url', labels: [...HOME_WORK.slice(0, 2), 'Blog', 'Sonstige'], placeholder: 'https://' },
  adr: { key: 'adr', label: tr('common.address'), input: 'text', labels: ['Lived', 'Work', 'Born', 'Grew-Up'], ownLabelsOnly: true, placeholder: tr('common.address-example') },
  date: { key: 'date', label: tr('common.date'), input: 'date', labels: ['Geburtstag', 'Jahrestag', 'Hochzeitstag', 'Todestag'] },
  // value: BCP 47 tag ("de", "ksh", "de-AT"); one entry per level reached, with `level` and `start` (see languages.ts)
  lang: { key: 'lang', label: tr('common.language'), input: 'text', vcard: 'LANG' },
  note: { key: 'note', label: tr('common.note'), input: 'note' },
}

/** Name rows at the top of a person card, in this order. */
export const PERSON_NAME_KEYS = ['prefix', 'givenName', 'additionalName', 'familyName', 'suffix', 'nickname']
export const PERSON_NAME_ALWAYS = ['givenName', 'familyName', 'nickname']
/** Labelled list sections, in this order (the same order as the add buttons above the notes). */
export const PERSON_LIST_KEYS = ['social', 'tel', 'email', 'adr', 'url', 'lang', 'org', 'title', 'date']
export const PERSON_LIST_ALWAYS: string[] = []
/**
 * Company/position (vCard ORG/TITLE) are no longer offered: people are linked to organisations
 * instead ("arbeitet bei", "Mitglied bei" …). Old values stay visible while they are filled.
 */
export const PERSON_LEGACY_KEYS = ['org', 'title']
/**
 * Offered under "Feld hinzufügen", in groups (names, ways to reach someone, dates, note);
 * organisations are added under "Experience".
 */
export const PERSON_ADDABLE = [['nickname', 'additionalName', 'prefix', 'suffix'], ['adr', 'tel', 'email', 'social', 'url'], ['date', 'lang'], ['note']]
/** "… hinzufügen" buttons right above the notes, always there (they invite filling these in). */
export const PERSON_QUICK_ADD = ['social', 'tel', 'email', 'adr', 'date']

export const ORG_FIELDS: Record<string, FieldDef> = {
  name: { key: 'name', label: tr('common.name'), input: 'text', placeholder: tr('field.org-name') },
  // '' = an organisation of its own, 'department' = part of another one
  orgKind: { key: 'orgKind', label: tr('common.type'), input: 'text' },
  // these two are edited together (OrgDetails); codes and values: see legalForms.ts
  legalForm: { key: 'legalForm', label: tr('common.legal-form'), input: 'text' },
  nonprofit: { key: 'nonprofit', label: tr('common.nonprofit'), input: 'text' },
  // stored like a person's dates (birthday, day of death): the label says what it is
  date: { key: 'date', label: tr('common.date'), input: 'date', labels: ['Gegründet', 'Aufgelöst', 'Umbenannt', 'Jubiläum'], ownLabelsOnly: true },
  url: { key: 'url', label: tr('field.website'), input: 'url', labels: ['Webseite', 'Sonstige'], placeholder: 'https://' },
  social: PERSON_FIELDS.social,
  tel: { key: 'tel', label: tr('common.phone'), input: 'tel', labels: ['Arbeit', 'Mobil', 'Sonstige'] },
  email: { key: 'email', label: tr('common.email'), input: 'email', labels: ['Arbeit', 'Sonstige'] },
  // where an organisation is: like a person's addresses, with its own suggestions for what is there
  adr: { key: 'adr', label: tr('common.location'), input: 'text', labels: ['Headquarter', 'Geschäftsstelle', 'Hauptgebäude', 'Sekretariat', 'Filiale', 'Impressum', 'Postfach'], ownLabelsOnly: true, optionalLabel: true, placeholder: tr('common.address-example') },
  // without its kind: a VAT number begins with its country
  taxNo: { key: 'taxNo', label: tr('field.tax-no'), input: 'text' },
  note: { key: 'note', label: tr('common.note'), input: 'note' },
}
/** Labelled list sections of an organisation, in this order (phone etc. also come from the iPhone). */
export const ORG_LIST_KEYS = ['social', 'url', 'tel', 'email', 'adr', 'taxNo', 'date']
/** Labels of the dates that begin and end an organisation. */
export const ORG_DATE_LABELS = { founded: 'Gegründet', dissolved: 'Aufgelöst' }
export const ORG_ADDABLE = [['name'], ['adr', 'tel', 'email', 'social', 'url'], ['date', 'taxNo'], ['note']]
export const ORG_QUICK_ADD = ['social', 'url', 'tel', 'email', 'adr', 'date']

export const fieldsFor = (kind: string) => (kind === 'org' ? ORG_FIELDS : PERSON_FIELDS)
