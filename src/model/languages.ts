/*
 * Languages of a person (prop `lang`, vCard LANG). The value is a BCP 47 language tag, the way
 * browsers combine languages, regions, scripts and dialects: an ISO 639 code ("de", "ksh" for
 * Kölsch, "gsw" for Swiss German), optionally with a region or variant ("de-AT", "pt-BR",
 * "ca-ES-valencia"). A dialect that has no code of its own is the base language with a private
 * use part ("de-x-berlinerisch"); its name as typed is kept in the prop's label.
 *
 * Every language has a list of levels, each with the date it was reached (field `levels`, JSON):
 * [{ "l": "B2", "d": "2019-06", "a": "+1" }, …]. The level with the latest date is the current one.
 */

/** ISO 639-1: the languages with a two-letter code (names come from the browser, in German). */
const ISO_639_1 =
  'aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(' ')

/** Regional languages and dialects with a code of their own (ISO 639-2/3), and regional variants. */
const MORE = [
  // German-speaking area
  'gsw', 'bar', 'ksh', 'nds', 'frr', 'stq', 'hsb', 'dsb', 'pfl', 'swg', 'sli', 'vmf', 'wae', 'de-AT', 'de-CH', 'nl-BE',
  // elsewhere in Europe
  'sco', 'szl', 'csb', 'ast', 'ext', 'scn', 'nap', 'vec', 'lij', 'lmo', 'pms', 'fur', 'mwl', 'lad', 'rom', 'sma', 'smn', 'sms', 'ca-ES-valencia',
  // regional variants of big languages
  'en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IE', 'en-IN', 'es-ES', 'es-419', 'es-MX', 'es-AR', 'fr-FR', 'fr-CA', 'fr-CH', 'fr-BE', 'pt-PT', 'pt-BR', 'it-CH', 'zh-Hans', 'zh-Hant', 'sr-Latn', 'sr-Cyrl',
  // Arabic and Chinese varieties, Kurdish, creoles
  'arz', 'ary', 'arq', 'apc', 'yue', 'nan', 'hak', 'wuu', 'ckb', 'kmr', 'pcm', 'tpi', 'haw',
  // sign languages
  'gsg', 'ase', 'bfi', 'sgg', 'asq', 'fsl',
  // historical and constructed
  'grc', 'goh', 'gmh', 'ang', 'non', 'got', 'tlh', 'jbo',
]

/** German names for tags that some browsers (e.g. Chromium with reduced ICU data) don't know. */
const OWN_NAMES: Record<string, string> = {
  swg: 'Schwäbisch',
  apc: 'Levantinisches Arabisch',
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
  gsw: 'Schweizerdeutsch',
  bar: 'Bairisch',
  ksh: 'Kölsch',
  nds: 'Niederdeutsch',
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
export function knownName(tag: string): string {
  if (OWN_NAMES[tag]) return OWN_NAMES[tag]
  try {
    return names?.of(tag) ?? ''
  } catch {
    return ''
  }
}

/** The name to show: own dialect name (label), else the tag's name, else its base language with the rest. */
export function languageLabel(tag: string, custom?: string): string {
  if (custom?.trim()) return custom.trim()
  const known = knownName(tag)
  if (known) return known
  const base = tag.split('-x-')[0]
  const baseName = base !== tag ? knownName(base) : ''
  return baseName ? `${baseName} (${tag.split('-x-')[1]})` : tag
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
  for (const tag of [...ISO_639_1, ...MORE]) {
    const name = knownName(tag)
    if (!name || seen.has(tag)) continue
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

/** One level and when it was reached (ISO date, maybe partial; approx like on other dates). */
export type LevelEntry = { l: string; d?: string; a?: string }

export function parseLevels(json: unknown): LevelEntry[] {
  if (typeof json !== 'string' || !json) return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((x) => x && typeof x.l === 'string').map((x) => ({ l: x.l, ...(x.d ? { d: String(x.d) } : {}), ...(x.a ? { a: String(x.a) } : {}) })) : []
  } catch {
    return []
  }
}
export const levelsString = (list: LevelEntry[]) => (list.length ? JSON.stringify(list) : '')

/** Newest first (undated at the end, in the order entered). */
export function sortLevels(list: LevelEntry[]): LevelEntry[] {
  return list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.d ? 0 : 1) - (b.e.d ? 0 : 1) || (b.e.d ?? '').localeCompare(a.e.d ?? '') || a.i - b.i)
    .map((x) => x.e)
}
export const currentLevel = (list: LevelEntry[]) => sortLevels(list)[0]
