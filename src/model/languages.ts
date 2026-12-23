/*
 * Languages of a person (prop `lang`, vCard LANG). The value is a BCP 47 language tag, the way
 * browsers combine languages, regions, scripts and dialects, in this order of preference:
 * 1. an ISO 639 code of its own ("ksh" Kölsch, "bar" Bairisch, "gsw" Alemannisch)
 * 2. a language with region or registered variant ("de-AT", "pt-BR", "ca-ES-valencia", "en-scouse")
 * 3. the language plus a Glottolog code as private use part ("de-x-berl1235" Berlinerisch), see DIALECTS
 * Only a name typed in by hand that is in none of the lists gets "und-x-<slug>", with the name in
 * the prop's label. Levels: one prop per level reached, see LEVEL_FIELD.
 */

/** ISO 639-1: the languages with a two-letter code (names come from the browser, in German). */
const ISO_639_1 =
  'aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(' ')

/** Regional languages and dialects with a code of their own (ISO 639-2/3), and regional variants. */
const MORE = [
  // German-speaking area
  'gsw', 'bar', 'ksh', 'nds', 'sxu', 'frr', 'stq', 'hsb', 'dsb', 'pfl', 'swg', 'sli', 'vmf', 'wae', 'de-AT', 'de-CH', 'nl-BE',
  // elsewhere in Europe
  'sco', 'szl', 'csb', 'ast', 'ext', 'scn', 'nap', 'vec', 'lij', 'lmo', 'pms', 'fur', 'mwl', 'lad', 'rom', 'sma', 'smn', 'sms', 'ca-ES-valencia',
  // regional variants of big languages
  'en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IE', 'en-IN', 'es-ES', 'es-419', 'es-MX', 'es-AR', 'fr-FR', 'fr-CA', 'fr-CH', 'fr-BE', 'pt-PT', 'pt-BR', 'it-CH', 'zh-Hans', 'zh-Hant', 'sr-Latn', 'sr-Cyrl',
  // Arabic and Chinese varieties, Kurdish, creoles
  'arz', 'ary', 'arq', 'apc', 'afb', 'yue', 'nan', 'hak', 'wuu', 'ckb', 'kmr', 'pcm', 'tpi', 'haw',
  // sign languages
  'gsg', 'ase', 'bfi', 'sgg', 'asq', 'fsl',
  // historical and constructed
  'grc', 'goh', 'gmh', 'ang', 'non', 'got', 'tlh', 'jbo',
]

/**
 * Dialects without an ISO 639 code or registered BCP 47 variant: the language they belong to plus
 * their Glottolog code (glottolog.org, always 4 letters + 4 digits) as private use part. "en-scouse"
 * is a registered variant. Kept short on purpose: everything with a real code is in the lists above.
 */
const DIALECTS: Record<string, string> = {
  'de-x-berl1235': 'Berlinerisch',
  'de-x-hess1238': 'Hessisch',
  'de-x-thur1252': 'Thüringisch',
  'de-x-rhin1244': 'Rheinfränkisch',
  'de-x-luxe1241': 'Moselfränkisch',
  'gsw-x-lowa1241': 'Niederalemannisch (Badisch)',
  'gsw-x-alsa1241': 'Elsässisch',
  'bar-x-vien1238': 'Wienerisch',
  'bar-x-tyro1234': 'Tirolerisch',
  'en-scouse': 'Scouse (Liverpool)',
  'en-x-sout3302': 'Südstaaten-Englisch',
  'es-x-anda1279': 'Andalusisch',
}

/** Fallback German names, for tags the browser doesn't know (e.g. Chromium with reduced ICU data). */
const OWN_NAMES: Record<string, string> = {
  ...DIALECTS,
  sxu: 'Obersächsisch',
  nds: 'Niederdeutsch',
  gsw: 'Schweizerdeutsch',
  swg: 'Schwäbisch',
  apc: 'Levantinisches Arabisch',
  afb: 'Golf-Arabisch',
  gsg: 'Deutsche Gebärdensprache',
  bfi: 'Britische Gebärdensprache',
  sgg: 'Deutschschweizer Gebärdensprache',
  asq: 'Österreichische Gebärdensprache',
  fsl: 'Französische Gebärdensprache',
  aa: 'Afar',
  ab: 'Abchasisch',
  ae: 'Avestisch',
  av: 'Awarisch',
  ba: 'Baschkirisch',
  bi: 'Bislama',
  bo: 'Tibetisch',
  ce: 'Tschetschenisch',
  ch: 'Chamorro',
  cr: 'Cree',
  cu: 'Kirchenslawisch',
  cv: 'Tschuwaschisch',
  dz: 'Dzongkha',
  ff: 'Ful',
  fj: 'Fidschi',
  gv: 'Manx',
  ho: 'Hiri-Motu',
  hz: 'Herero',
  ie: 'Interlingue',
  ii: 'Yi',
  ik: 'Inupiak',
  io: 'Ido',
  iu: 'Inuktitut',
  kg: 'Kongolesisch',
  ki: 'Kikuyu',
  kj: 'Kwanyama',
  kl: 'Grönländisch',
  kr: 'Kanuri',
  ks: 'Kaschmiri',
  kv: 'Komi',
  kw: 'Kornisch',
  li: 'Limburgisch',
  lu: 'Luba-Katanga',
  mh: 'Marschallesisch',
  na: 'Nauruisch',
  nd: 'Nord-Ndebele',
  ng: 'Ndonga',
  nr: 'Süd-Ndebele',
  nv: 'Navajo',
  oj: 'Ojibwa',
  os: 'Ossetisch',
  pi: 'Pali',
  rn: 'Rundi',
  sc: 'Sardisch',
  se: 'Nordsamisch',
  sg: 'Sango',
  ss: 'Swazi',
  ty: 'Tahitisch',
  ve: 'Venda',
  vo: 'Volapük',
  za: 'Zhuang',
  bar: 'Bairisch',
  ksh: 'Kölsch',
  frr: 'Nordfriesisch',
  stq: 'Saterfriesisch',
  hsb: 'Obersorbisch',
  dsb: 'Niedersorbisch',
  pfl: 'Pfälzisch',
  sli: 'Schlesisch (Niederschlesisch)',
  vmf: 'Mainfränkisch',
  wae: 'Walliserdeutsch',
  sco: 'Schottisch',
  szl: 'Schlesisch (Wasserpolnisch)',
  csb: 'Kaschubisch',
  ext: 'Extremadurisch',
  scn: 'Sizilianisch',
  nap: 'Neapolitanisch',
  vec: 'Venetisch',
  lij: 'Ligurisch',
  lmo: 'Lombardisch',
  pms: 'Piemontesisch',
  fur: 'Friaulisch',
  mwl: 'Mirandesisch',
  lad: 'Ladino',
  rom: 'Romani',
  sma: 'Südsamisch',
  smn: 'Inari-Samisch',
  sms: 'Skolt-Samisch',
  'ca-ES-valencia': 'Katalanisch (Spanien, Valencianisch)',
  arz: 'Ägyptisches Arabisch',
  ary: 'Marokkanisches Arabisch',
  arq: 'Algerisches Arabisch',
  nan: 'Min Nan',
  hak: 'Hakka',
  wuu: 'Wu',
  pcm: 'Nigerianisches Pidgin',
  tpi: 'Neumelanesisch',
  ase: 'Amerikanische Gebärdensprache',
  grc: 'Altgriechisch',
  goh: 'Althochdeutsch',
  gmh: 'Mittelhochdeutsch',
  ang: 'Altenglisch',
  non: 'Altnordisch',
  got: 'Gotisch',
  tlh: 'Klingonisch',
  jbo: 'Lojban',
}

const names = (() => {
  try {
    return new Intl.DisplayNames(['de'], { type: 'language', fallback: 'none' })
  } catch {
    return null
  }
})()

/** The German name of a tag ("ksh" → "Kölsch"), or '' if nobody knows it. */
/** The browser's name first; our list only where the browser knows none (or can't read the tag, e.g. "de-x-berlin"). */
export function knownName(tag: string): string {
  try {
    const name = names?.of(tag)
    if (name) return name
  } catch {
    /* private use tags make some browsers throw */
  }
  return OWN_NAMES[tag] ?? ''
}

/** The name to show: own dialect name (label), else the tag's name, else its base language with the rest. */
export function languageLabel(tag: string, custom?: string): string {
  if (custom?.trim()) return custom.trim()
  const known = knownName(tag)
  const base = tag.split('-x-')[0]
  const name = known || (base !== tag && knownName(base) ? `${knownName(base)} (${tag.split('-x-')[1]})` : tag)
  // a dialect or regional language says which language it belongs to: "Kölsch (Deutsch)"
  const primary = tag.split('-')[0]
  const parent = PARENT[tag] ?? (tag.includes('-x-') && known ? (PARENT[primary] ?? primary) : '')
  const parentName = parent && parent !== 'und' ? knownName(parent) : ''
  return parentName && !name.includes(parentName) ? `${name} (${parentName})` : name
}

/** The language that a dialect or regional language with a code of its own belongs to. */
const PARENT: Record<string, string> = {
  ...Object.fromEntries(['gsw', 'bar', 'ksh', 'nds', 'sxu', 'pfl', 'swg', 'sli', 'vmf', 'wae'].map((t) => [t, 'de'])),
  ...Object.fromEntries(['arz', 'ary', 'arq', 'apc', 'afb'].map((t) => [t, 'ar'])),
  ...Object.fromEntries(['yue', 'nan', 'hak', 'wuu'].map((t) => [t, 'zh'])),
  ...Object.fromEntries(['scn', 'nap', 'vec', 'lij', 'lmo', 'pms'].map((t) => [t, 'it'])),
  ext: 'es',
  ckb: 'ku',
  kmr: 'ku',
}

/** A typed tag, cleaned up ("DE-at" → "de-AT"), or '' if it isn't one. */
export function canonicalTag(text: string): string {
  const t = text.trim().replace(/_/g, '-')
  if (!/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(t)) return ''
  try {
    return Intl.getCanonicalLocales(t)[0] ?? ''
  } catch {
    return ''
  }
}

/** A dialect without a code of its own: base language + private use part from its name. */
export function dialectTag(base: string, name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 8)
  return slug ? `${base.split('-x-')[0]}-x-${slug}` : base
}

export type LanguageOption = { tag: string; name: string }

/** Every language to pick from, by name. */
export const LANGUAGES: LanguageOption[] = (() => {
  const seen = new Set<string>()
  const out: LanguageOption[] = []
  for (const tag of [...ISO_639_1, ...MORE, ...Object.keys(DIALECTS)]) {
    if (!knownName(tag) || seen.has(tag)) continue
    const name = languageLabel(tag)
    seen.add(tag)
    out.push({ tag, name })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de'))
})()

// ---------------------------------------------------------------- levels

/** Levels to pick from: the CEFR levels (A1 … C2) and plain words; order = from best to just started. */
export const LEVELS = [
  { key: 'native', label: 'Muttersprache' },
  { key: 'fluent', label: 'Fließend' },
  { key: 'C2', label: 'C2 · Kompetente Sprachverwendung' },
  { key: 'C1', label: 'C1 · Fachkundige Sprachkenntnisse' },
  { key: 'B2', label: 'B2 · Selbständige Sprachverwendung' },
  { key: 'B1', label: 'B1 · Fortgeschrittene Sprachverwendung' },
  { key: 'A2', label: 'A2 · Grundlegende Kenntnisse' },
  { key: 'A1', label: 'A1 · Anfänger' },
  { key: 'basic', label: 'Grundkenntnisse' },
  { key: 'passive', label: 'Versteht, spricht kaum' },
  { key: 'learning', label: 'Lernt gerade' },
  { key: 'paused', label: 'Lernen pausiert' },
  { key: 'forgotten', label: 'Verlernt' },
] as const
export type LevelKey = (typeof LEVELS)[number]['key']
/** short form for the row ("B2", "Muttersprache") */
export const levelShort = (key: string) => (/^[ABC][12]$/.test(key) ? key : (LEVELS.find((l) => l.key === key)?.label ?? key))

/**
 * Every entry is one prop `lang`: value = tag, `level` = level key, `start` = when it was reached
 * (ISO date, maybe partial) with `startApprox` like on addresses; `label` only for a name typed in
 * by hand. A language with several entries is shown as one timeline, newest on top.
 */
export const LEVEL_FIELD = 'level'
export const START_FIELD = 'start'
export const START_APPROX_FIELD = 'startApprox'

/** Newest first (undated at the end, in the order entered). */
export function newestFirst<T>(list: T[], date: (x: T) => string): T[] {
  return list
    // without a year it says nothing about the order
    .map((e, i) => ({ e, i, d: date(e).startsWith('-') ? '' : date(e) }))
    .sort((a, b) => (a.d ? 0 : 1) - (b.d ? 0 : 1) || b.d.localeCompare(a.d) || a.i - b.i)
    .map((x) => x.e)
}
