import type { Known } from './factNames'
import { fold } from './text'

/*
 * Reads a sentence without AI, on the device: who and what is named in it, what the person thinks
 * of it, and when. Rules for German everyday sentences; they rather leave something out than guess.
 * A sentence it is not sure about (`unsure`) is read again by an AI, see factAi.ts.
 */

/** avoid: allergies, intolerances, diets, fears. has/does: said about somebody, without an opinion. */
export type Stance = 'like' | 'dislike' | 'avoid' | 'wish' | 'can' | 'has' | 'does' | ''
/**
 * `words`: as they stand in the sentence, from letter `at` on. id: somebody or something known (words that mean
 * several, like "Eltern", stand there once for each); thing: a new thing of that name.
 */
export type ReadMention = {
  words: string
  at?: number
  id?: string
  /** who it may be, the most likely first */
  maybe?: string[]
  /** `id` is only the most likely one */
  guess?: boolean
  /** somebody without a name ("sein", "Eltern", "der Chef"): people are asked who it is */
  ask?: boolean
  /** … and it is more than one */
  many?: boolean
  thing?: string
  broader?: string
  stance?: Stance
}
/** Words that are settled already, by hand or as they were read before. Without ids: still open. */
export type Span = { from: number; to: number; ids: string[]; person?: boolean; guess?: boolean; ask?: boolean; many?: boolean; maybe?: string[] }
export type Reading = { stance: Stance; mentions: ReadMention[]; /** ids of whom it is about */ about: string[]; start?: string; end?: string; /** the rules may have got it wrong */ unsure?: boolean }

const L = '\\p{L}\\p{N}'
const word = (src: string, flags = 'iu') => new RegExp(`(?<![${L}])(?:${src})(?![${L}])`, flags)

/** The first that fits counts, so the special ones stand before the general ones. */
const STANCES: [Stance, RegExp][] = [
  ['avoid', word('allergisch|allergi\\w+|\\p{L}*unverträglich\\p{L}*|\\p{L}*intoleran\\p{L}*|\\p{L}*allergie\\p{L}*|(?:bekommt|kriegt|bekomme|kriege)(?=.*(?:ausschlag|bauchschmerzen|bauchweh|migräne|kopfschmerzen|durchfall))|(?:vertr[aä]g\\w*|darf|dürfen|darfst)(?=.*(?<!\\p{L})(?:kein\\w*|nicht))|vegetarier\\w*|vegetarisch\\w*|veganer\\w*|vegan\\w*|angst vor|fürchtet sich')],
  ['dislike', word('hass\\p{L}*|ungern|verabscheut|hält nichts von|einen (?:großen )?bogen um|nichts anfangen|auf die nerven|graut es|ekelt sich|(?:will|braucht|möcht\\p{L}*|wünsch\\p{L}*|mag|mags|magst|mochte\\w*|mögen|liebt|isst|esse|trinkt|trinke|hört|schaut|guckt|steht|gern\\w*|interessier\\w*)(?=.*(?<!\\p{L})(?:kein\\w*|nicht|nie|nichts))|(?:kein\\w*|nicht)(?=.*(?<!\\p{L})(?:mag|mögen|leiden|ausstehen|gern\\w*|gefallen|schmeck\\w*))|nicht leiden|nicht ausstehen|eklig|(?:find\\p{L}*|fand\\w*)(?=.*(?<!\\p{L})(?:blöd|doof|schlecht|schlimm|langweilig|furchtbar|schrecklich|nervig|nicht (?:so )?(?:gut|toll|schön))(?!\\p{L}))')],
  ['wish', word('wünsch\\p{L}*|hätte\\w* (?:\\S+ ){0,3}gern\\w*|würde\\w* (?:\\S+ ){0,6}freuen|möcht\\p{L}*|braucht|brauchst|brauche|will|sucht|suche')],
  ['like', word('mag|magst|mögen|mochte\\w*|lieb(?:t|e|en|te|ten|st)|steht (?:total |sehr )?auf|gern|gerne|am liebsten|lieblings\\p{L}*|fan (?:von|der|des)|interessier\\p{L}*|begeister\\p{L}*|schmeck\\p{L}*|gefällt|gefallen|sammelt|schwärmt|vergöttert|fährt (?:total |voll |sehr )?auf|leidenschaft\\p{L}*|begeistert|empfehl\\p{L}*|(?:find\\p{L}*|fand\\w*)(?=.*(?<!\\p{L})(?:gut|toll|super|schön|klasse|großartig|spannend|lecker|cool|interessant)(?!\\p{L}))|freut sich über')],
  ['can', word('kann|können|kannst|konnte|kennt sich|kenne mich|spricht|sprechen|spielt|spiele|beherrscht|repariert|weiß viel')],
  ['has', word('hat|habe|haben|besitzt|gehört|trägt')],
  ['does', word('ist|war|bin|sind|arbeitet\\w*|studier\\p{L}*|macht\\w*|fährt|geht|zieht|wohnt|lebt|liest|hört|schaut|näht|\\p{L}{3,}t')],
]
const stanceOf = (s: string): Stance => STANCES.find(([, r]) => r.test(s))?.[0] ?? ''

/** Verbs that say what somebody does and nothing more; any other verb may mean more than that. */
const PLAIN = word('ist|war|bin|sind|arbeite\\w*|studier\\p{L}*|macht\\w*|wohnt\\w*|lebt\\w*|hat|habe|haben|hatte\\w*|heißt|kommt|zieht|zog|heiratet\\w*')
/** Words the rules cannot weigh: doubt, exceptions, comparisons, what used to be. */
const HARD = word('ob|weil|wenn|obwohl|dass|damit|außer|statt|anstatt|lieber|kaum|fast|früher|damals|mittlerweile|inzwischen|nicht mehr|nicht nur|nicht so|weder|angeblich|vielleicht|wahrscheinlich|vermutlich|wohl|glaube?|glaubt|soll|sollte|würde|abgesehen|eigentlich|je|einzige\\w*|deren|dessen')
const MANY_WORDS = 14

/** Nouns that say when or how much, not what it is about. */
const NO_THING = new Set(
  'jahr jahre jahren jahres monat monate monaten woche wochen tag tage tagen stunde stunden minute minuten uhr mal prozent euro meter kilo sommer winter herbst fruhling morgen abend abends nacht mittag nachmittag wochenende januar februar marz april mai juni juli august september oktober november dezember montag dienstag mittwoch donnerstag freitag samstag sonntag angst fan fans gast gaste lust ahnung zeit ding dinge sache sachen leute person personen art weise fall ende anfang geburtstag mutter vater bruder schwester sohn tochter kind kinder freund freundin mann frau eltern geschwister grosseltern oma opa onkel tante cousin cousine herr alter anderes nichts etwas alles viel wenig allergie unvertraglichkeit vegetarier vegetarierin veganer veganerin ausschlag bauchschmerzen bauchweh migrane kopfschmerzen durchfall bogen nerven sich ich er sie es du wir ihr'.split(' '),
)

const MONTHS = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
const NUMBERS = ['null', 'ein', 'zwei', 'drei', 'vier', 'funf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwolf']
const pad = (n: number) => String(n).padStart(2, '0')

/** When it was or since when it is so, as far as the sentence says it. */
export function readDates(text: string, today: Date): { start?: string; end?: string } {
  const s = fold(text), y = today.getFullYear()
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const ago = (days: number) => iso(new Date(y, today.getMonth(), today.getDate() - days))
  const M = MONTHS.join('|')
  /** "3.5.2024", "3. Mai 2024", "Mai 2024", "2024" */
  const D = `(?:(\\d{1,2})\\.\\s?(?:(\\d{1,2})\\.|(${M}))\\s?(\\d{4})?|(${M})\\s?(\\d{4})?|((?:19|20)\\d\\d))`
  const at = (m: RegExpMatchArray | null, i = 1): string | undefined => {
    if (!m) return undefined
    const [d, mon, name, year, name2, year2, only] = m.slice(i, i + 7)
    if (only) return only
    const month = mon ? Number(mon) : MONTHS.indexOf(name ?? name2) + 1
    if (month < 1 || month > 12 || Number(d ?? 1) > 31) return undefined
    const yy = year ?? year2
    // without a year only the day is sure (a birthday), a bare month says too little
    if (!yy) return d ? `--${pad(month)}-${pad(Number(d))}` : undefined
    return `${yy}-${pad(month)}${d ? `-${pad(Number(d))}` : ''}`
  }
  const both = s.match(new RegExp(`(?:von |zwischen )?${D}(?: bis | - |–| und )${D}`))
  if (both && at(both) && at(both, 8)) return { start: at(both), end: at(both, 8) }
  const since = s.match(/\bseit (\d+|ein(?:em|er)?|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|elf|zwolf) (jahr|monat|woche)/)
  if (since) {
    const n = /\d/.test(since[1]) ? Number(since[1]) : NUMBERS.indexOf(since[1].replace(/^ein.*/, 'ein'))
    if (since[2] === 'jahr') return { start: String(y - n) }
    const d = since[2] === 'monat' ? new Date(y, today.getMonth() - n, 1) : new Date(y, today.getMonth(), today.getDate() - 7 * n)
    return { start: iso(d).slice(0, 7) }
  }
  const from = at(s.match(new RegExp(`\\b(?:seit|ab)(?: de[mr])? ${D}`)))
  if (from) return { start: from }
  const until = at(s.match(new RegExp(`\\bbis(?: zum| ende)? ${D}`)))
  if (until) return { end: until }
  const day = /\bvorgestern\b/.test(s) ? ago(2) : /\bgestern\b/.test(s) ? ago(1) : /\bheute\b/.test(s) ? ago(0) : /\bletztes jahr\b/.test(s) ? String(y - 1) : /\bdieses jahr\b/.test(s) ? String(y) : at(s.match(new RegExp(`(?<![\\d.])${D}(?!\\d)`)))
  return day ? { start: day, end: day } : {}
}

type Found = Omit<ReadMention, 'id' | 'at'> & { ids: string[]; person?: boolean; /** only says whose somebody is ("Annas Bruder") */ owns?: boolean; from: number; to: number }

/** So much more one has to do with the first than with the second of the same name: it is the first. */
const sureOf = (ranks: number[]) => ranks[0] >= 3 && ranks[0] >= 2 * (ranks[1] ?? 0)

/** Known names in the text, the longest first; a genitive counts too ("Annas Bruder"). */
function findKnown(text: string, known: Known[], prefer: string[], rank: (id: string) => number, free: (from: number, to: number) => boolean): Found[] {
  const lower = text.toLowerCase()
  const out: Found[] = []
  for (const k of known) {
    const name = k.name.toLowerCase()
    for (let i = lower.indexOf(name); i >= 0; i = lower.indexOf(name, i + 1)) {
      let to = i + name.length
      if (/[\p{L}\p{N}]/u.test(text[i - 1] ?? '')) continue
      // "mark" is not Mark, but "@mark" is meant
      if (text[i] === text[i].toLowerCase() && k.name[0] !== text[i] && text[i - 1] !== '@') continue
      const rest = text.slice(to).match(k.loose ? /^(?:en|n|e|s|er)?(?![\p{L}\p{N}])/u : /^(?:s|’s|'s)?(?![\p{L}\p{N}])/u)
      if (!rest) continue
      to += rest[0].length
      const from = text[i - 1] === '@' ? i - 1 : i
      if (!free(from, to) || out.some((f) => from < f.to && to > f.from)) continue
      const id = k.ids.length === 1 ? k.ids[0] : prefer.find((x) => k.ids.includes(x))
      // of several the one the writer has most to do with
      const maybe = id ? [] : k.ids.map((x) => ({ x, n: rank(x) })).sort((a, b) => b.n - a.n)
      const start = text[from] === '@' ? from + 1 : from
      out.push({ words: text.slice(start, to), ids: [id ?? maybe[0].x], ...(id ? {} : { maybe: maybe.map((m) => m.x), ...(sureOf(maybe.map((m) => m.n)) ? {} : { guess: true }) }), person: k.person, from: start, to })
    }
  }
  return out
}

const OPINION = '(?:mag|mögen|liebt|lieben|hasst|hassen|verträgt|isst|trinkt|findet)'
/** The object stands first: "Marmelade mag …" (a pronoun or an article does not). */
const OBJECT_FIRST = new RegExp(`^(?!(?:Er|Sie|Es|Man|Wir|Ihr|Du|Ich|Das|Die|Der|Den)\\s)\\p{Lu}[\\p{L}-]* ${OPINION} (?=\\p{Lu}|ich |er |sie )`, 'u')

const FIRST = word('ich|mir|mich')

// ---------------------------------------------------------------- people without a name

/** "er", "sein Bruder", but not "das kann sein". */
const THIRD = new RegExp(`(?<![${L}])(?:[Ee]r|[Ii]hm|[Ii]hn|[Ss]ie|[Ss]ein(?=\\s+(?:\\p{Ll}+\\s+)?\\p{Lu})|[Ss]eine[mnrs]?|[Ii]hr|[Ii]hre[mnrs]?|[Ii]hnen|[Dd]eren|[Dd]essen(?=\\s+(?:\\p{Ll}+\\s+)?\\p{Lu}))(?![${L}])`, 'u')
const WE = word('wir|uns|unser(?:e[mnrs]?)?')
const MINE = word('mein(?:e[mnrs]?)?')

/** What relatives are called, and what they are called in kinship.ts. */
const KIN: [name: string, words: string, many?: boolean][] = [
  ['Elternteil', 'eltern', true], ['Elternteil', 'mutter|mutti|mama|vater|vati|papa'],
  ['Geschwister', 'geschwister|geschwistern|brüdern?|schwestern', true], ['Geschwister', 'bruders?|schwester'],
  ['Kind', 'kindern?|söhnen?|töchtern?', true], ['Kind', 'sohn(?:e?s)?|tochter'],
  ['Großelternteil', 'großeltern', true], ['Großelternteil', 'oma|omi|opa|großmutter|großvater'],
  ['Enkelkind', 'enkelkinder[n]?|enkelinnen', true], ['Enkelkind', 'enkel(?:in|sohn|tochter|kind)?'],
  ['Onkel/Tante', 'onkel|tante'], ['Neffe/Nichte', 'neffen?|nichte'],
  ['Cousin/Cousine 1. Grades', 'cousins|cousinen', true], ['Cousin/Cousine 1. Grades', 'cousin|cousine'],
  ['Schwiegerelternteil', 'schwiegereltern', true], ['Schwiegerelternteil', 'schwiegermutter|schwiegervater'],
  ['Schwager/Schwägerin', 'schwager|schwägerin'],
  ['partner', '(?:ehe)?partner(?:in)?|(?:ehe)?mann|(?:ehe)?frau|verlobter?'],
]
const KIN_WORDS = KIN.map(([name, words, many]) => ({ name, many: !!many, is: new RegExp(`^(?:${words})$`, 'iu') }))
/** These are also said without meaning anybody in particular: only with "der", "mein", "Annas" … before them. */
const LOOSE_KIN = /^(?:kinder|söhne|töchter|enkel|partner|ehe|mann|frau|verlobt)/iu
const ROLES = '\\p{L}*(?:freund(?:e[sn]?|in(?:nen)?)?|kumpels?|kolleg(?:en?|in(?:nen)?)|chef(?:s|in(?:nen)?)?|vorgesetzten?|nachbar(?:n|s|in(?:nen)?)?|(?:mit)?bewohner(?:n|s|in(?:nen)?)?|mitbewohner(?:in)?|(?:ver)?mieter(?:n|s|in(?:nen)?)?|lehrer(?:n|s|in(?:nen)?)?|[aä]rzt(?:e[sn]?|in(?:nen)?)?|trainer(?:n|s|in(?:nen)?)?|therapeut(?:en|in(?:nen)?)?|professor(?:en|in(?:nen)?)?|patenkind(?:er|ern|s)?|patenonkel|patentante|zwillinge?n?|mitschüler(?:n|s|in(?:nen)?)?|kommiliton(?:en?|in(?:nen)?)|babysitter(?:s|in)?|stiefmutter|stiefvater|stiefeltern|familie)'
const SOMEBODY = new RegExp(`(?<![${L}])(?:${[...KIN.map((k) => k[1]), ROLES].join('|')})(?![${L}])`, 'giu')
/** plural of the words in ROLES */
const MANY_PEOPLE = /(?:innen|freunden?|kumpels|kollegen|chefs|vorgesetzten|nachbarn|bewohnern?|ärzten?|therapeuten|professoren|kinder|kindern|zwillingen?|kommilitonen|eltern|familie)$/iu
const MANY_BEFORE = /(?<!\p{L})(?:die|den|alle[nr]?|beiden?|meine|seine|ihre|unsere|deren|dessen|zwei|drei|vier) (?:\p{Ll}+ )?$/iu
/** "Anna ist meine Schwester", "arbeitet als Lehrerin": says what somebody is. */
const IS_ONE = /(?<!\p{L})(?:ist|sind|war|waren|wird|wurde|werden|bin|als|heißt)(?: (?:der|die|das|ein|eine|mein|meine|sein|seine|ihr|ihre|unser|unsere|auch|jetzt|noch|bald|\p{L}+s))*(?: \p{Ll}+)?\s$/iu
const DEFINITE = /(?<!\p{L})(?:de[rmns]|die|das|vom|zum|zur|beim|(?:mein|dein|sein|ihr|unser|deren|dessen)\p{Ll}*) (?:\p{Ll}+ )?$/iu
const POSSESSIVE = /(?<!\p{L})(mein|unser|sein|ihr|deren|dessen)(?:e[mnrs]?)? (?:\p{Ll}+ )?$/iu

type Around = { writer: string; on: string; /** `on` is a person */ onPerson: boolean; before: string; kin: (owner: string, name: string) => string[]; free: (from: number, to: number) => boolean; /** "Annas", but not "Thomas" */ genitive: (words: string) => boolean }

/** Adds everybody who is meant but not named: "sein", "wir", "Annas Eltern", "der Chef". */
function findNameless(text: string, found: Found[], { writer, on, onPerson, before, kin, free, genitive }: Around) {
  const named = found.filter((f) => f.person && !(f.ids[0] === writer && FIRST.test(f.words))).sort((a, b) => a.from - b.from)
  const we = WE.exec(text)
  if (we && writer && free(we.index, we.index + we[0].length)) found.push({ words: we[0], ids: [writer], ask: true, many: true, person: true, ...(named.length ? {} : { guess: true }), from: we.index, to: we.index + we[0].length })
  // whoever was named in the sentence is meant; if nobody was, it may be the one of the page or of the fact before
  const third = THIRD.exec(text)
  if (third && !named.length && free(third.index, third.index + third[0].length)) {
    const id = onPerson ? on : before
    const who: Found = { words: third[0], ids: id ? [id] : [], ask: true, person: true, ...(id && !onPerson ? { guess: true } : {}), from: third.index, to: third.index + third[0].length }
    found.push(who)
    named.push(who)
  }
  for (const m of text.matchAll(SOMEBODY)) {
    const from = m.index, to = from + m[0].length, pre = text.slice(0, from), post = text.slice(to)
    if (!/^\p{Lu}/u.test(m[0]) || !free(from, to) || IS_ONE.test(pre)) continue
    // "Bruder Jonas", "Tante Emma": the name says who it is
    if (/^ \p{Lu}/u.test(post)) continue
    const relative = KIN_WORDS.find((k) => k.is.test(m[0]))
    const owner = found.find((f) => f.person && f.to <= from && /^ (?:\p{Ll}+ )?$/u.test(text.slice(f.to, from)) && (genitive(f.words) || (f.to === from - 1 && /s$/.test(f.words))))
    const of = owner ? undefined : found.find((f) => f.person && f.from > to && /^ von $/u.test(text.slice(to, f.from)))
    if (!owner && !of && (!relative || LOOSE_KIN.test(m[0])) && !DEFINITE.test(pre)) continue
    const whose = POSSESSIVE.exec(pre)?.[1].toLowerCase()
    const pronoun = whose && found.find((f) => f.person && f.ask && !f.many && f.to <= from && f.from >= from - 25 && /^\s(?:\p{Ll}+ )?$/u.test(text.slice(f.to, from)))
    const subject = named.find((f) => f.to <= from) ?? named[0]
    const by = owner ?? of ?? (pronoun || undefined)
    const id = by ? by.ids[0] : whose === 'mein' || whose === 'unser' ? writer : (subject?.ids[0] ?? (onPerson ? on : ''))
    const many = relative ? relative.many : MANY_PEOPLE.test(m[0]) || (MANY_BEFORE.test(pre) && /(?:e|n|s)$/u.test(m[0]))
    const maybe = id && relative ? kin(id, relative.name) : []
    // of a mother or father it is not known which one it is; two parents are all there are
    const ids = many ? maybe : maybe.length === 1 ? maybe : []
    const sure = !by?.guess && !!ids.length && (many ? relative!.name !== 'Elternteil' || ids.length > 1 : relative!.name === 'partner')
    found.push({ words: m[0], ids, ask: true, person: true, ...(many ? { many } : {}), ...(maybe.length ? { maybe } : {}), ...(ids.length && !sure ? { guess: true } : {}), from, to })
  }
}

export type ReadOptions = {
  /** who says "ich" */
  writer?: string
  /** whose page it is written on: it is about them, unless it names somebody else as its subject */
  on?: string
  today?: Date
  /** words that are settled, and places where nothing is to be found (somebody said so) */
  fixed?: Span[]
  skip?: { from: number; to: number }[]
  /** whom the fact before was about: "sein" may mean them */
  before?: string
  /** relatives of somebody, by what they are called in kinship.ts ('partner' for a couple) */
  kin?: (owner: string, name: string) => string[]
  /** how much the writer has to do with somebody */
  rank?: (id: string) => number
}

/** `known`: names that may be meant, longest first (factNames.ts). */
export function readFact(text: string, known: Known[], { writer = '', on = '', today = new Date(), fixed = [], skip = [], before = '', kin = () => [], rank = () => 0 }: ReadOptions = {}): Reading {
  const found: Found[] = fixed.map((f) => ({ ...f, words: text.slice(f.from, f.to) }))
  const free = (from: number, to: number) => ![...found, ...skip].some((f) => from < f.to && to > f.from)
  // of two with the same name the one whose page this is, or who writes it
  found.push(...findKnown(text, known, [on, writer].filter(Boolean), rank, free))

  const me = FIRST.exec(text)
  if (me && writer && free(me.index, me.index + me[0].length)) found.push({ words: me[0], ids: [writer], person: true, from: me.index, to: me.index + me[0].length })
  findNameless(text, found, { writer, on, onPerson: !!on && known.some((k) => k.person && k.ids.includes(on)), before, kin, free, genitive: (w) => /(?:s|'|’)$/u.test(w) && !known.some((k) => k.name === w) })
  // "Seine Eltern", "Annas Bruder": it is not about whose they are
  for (const f of found)
    if (f.person && found.some((o) => o.person && o.from > f.to && /^\s(?:\p{Ll}+ )?$/u.test(text.slice(f.to, o.from))) && (/^(?:sein|ihr|deren|dessen|mein|unser)/i.test(f.words) || (/(?:s|'|’)$/.test(f.words) && !known.some((k) => k.name === f.words)))) f.owns = true
  const mine = found.some((f) => f.person) ? null : MINE.exec(text)
  if (mine && writer && free(mine.index, mine.index + mine[0].length)) found.push({ words: mine[0], ids: [writer], person: true, from: mine.index, to: mine.index + mine[0].length })

  // things: quoted words, and nouns (written with a capital) that are nobody's name
  for (const m of text.matchAll(/[„"“]([^„“”"]{2,60})[“”"]/gu)) {
    if (free(m.index, m.index + m[0].length)) found.push({ words: m[1], ids: [], thing: m[1], from: m.index + 1, to: m.index + 1 + m[1].length })
  }
  for (const m of text.matchAll(/(?<![\p{L}\p{N}@])\p{Lu}[\p{L}\p{N}]*(?:-[\p{L}\p{N}]+)*(?: \p{Lu}[\p{L}\p{N}]*(?:-[\p{L}\p{N}]+)*)*/gu)) {
    let from = m.index, words = m[0]
    // the first word of a sentence always has a capital: it says nothing
    if (/(^|[.!?]\s+)$/.test(text.slice(0, from))) {
      const cut = words.indexOf(' ')
      // … unless what somebody thinks of it follows: "Marmelade mag Anna nicht"
      if (cut < 0 && !OBJECT_FIRST.test(text.slice(from))) continue
      from += cut + 1
      words = words.slice(cut + 1)
    }
    // "3 Jahren Klavier"
    for (let cut = words.indexOf(' '); cut > 0 && NO_THING.has(fold(words.slice(0, cut))); cut = words.indexOf(' ')) {
      from += cut + 1
      words = words.slice(cut + 1)
    }
    // "Erdbeeren Ausschlag"
    for (let cut = words.lastIndexOf(' '); cut > 0 && NO_THING.has(fold(words.slice(cut + 1))); cut = words.lastIndexOf(' ')) words = words.slice(0, cut)
    if (words.length < 3 || !free(from, from + words.length) || words.split(/[ -]/).every((w) => NO_THING.has(fold(w)))) continue
    found.push({ words, ids: [], thing: words, from, to: from + words.length })
  }
  found.sort((a, b) => a.from - b.from)

  // what somebody thinks changes with the clause: "mag Käse, aber hasst Oliven"
  const cuts = [...text.matchAll(/[,;.!?](?=\s)|\s(?:aber|sondern|dafür|doch)\s|\sund (?=(?:\p{Ll}+t|mag|mögen|kann|will)\s)/gu)].map((m) => m.index + 1)
  const clauses = [0, ...cuts].map((from, i, all) => ({ from, stance: stanceOf(text.slice(from, all[i + 1])) }))
  // a plain "ist" or "geht" in a side clause does not end it, no verb at all goes on as before
  clauses.forEach((c, i) => {
    if (i && !c.stance) c.stance = clauses[i - 1].stance
  })
  const stanceAt = (pos: number) => clauses.findLast((c) => c.from <= pos)?.stance ?? ''

  // whom it is about: whoever is named first, before what they like ("Marmelade mag Thomas nicht" too)
  const persons = found.filter((f) => f.person && !f.owns)
  const first = persons[0]
  const about: string[] = []
  if (first) {
    about.push(...first.ids)
    // "Anna und Ben mögen …"
    for (let i = 1; i < persons.length; i++) {
      if (!/^\s*(,|und|&|sowie)\s*$/.test(text.slice(persons[i - 1].to, persons[i].from))) break
      about.push(...persons[i].ids)
    }
  } else if (on) about.push(on)
  // on somebody's page "mag Annas Kuchen" is about them, and names Anna
  if (on && first && !about.includes(on) && first.from > 0 && !OBJECT_FIRST.test(text) && !/^\s*(auch |am \p{L}+ |im \p{L}+ )?$/iu.test(text.slice(0, first.from))) about.splice(0, about.length, on)

  // "geht gern wandern": what somebody likes to do is a thing too
  for (const m of text.matchAll(/(?<!\p{L})(?:geht|gehe|gehen|fährt|fahre|mag|liebt|liebe|möchte|will|kann) (?:(?:sehr|total|gut|gerne?|nicht|mal|wieder) )*(\p{Ll}{3,}(?:en|ern|eln))(?=[.!]?$|,| und )/gu)) {
    const from = m.index + m[0].length - m[1].length
    if (!/^(?:gern\p{L}*|einen|keinen|meinen|seinen|ihren|haben|werden|sein|können|allen|vielen)$/u.test(m[1]) && free(from, from + m[1].length)) found.push({ words: m[1], ids: [], thing: m[1][0].toUpperCase() + m[1].slice(1), from, to: from + m[1].length })
  }
  found.sort((a, b) => a.from - b.from)

  const stance = clauses.find((c) => c.stance && c.stance !== 'does' && c.stance !== 'has')?.stance ?? clauses.find((c) => c.stance)?.stance ?? ''
  // who somebody is is for people to say, no reason to ask an AI
  const others = found.filter((f) => !f.maybe && !f.ask && !f.ids.some((id) => about.includes(id)))
  const opinion = !!stance && stance !== 'has' && stance !== 'does'
  const unsure = !stance || HARD.test(text) || text.split(/\s+/).length > MANY_WORDS || (!about.length && !persons.length) || (opinion ? !others.length : !PLAIN.test(text))
  return {
    stance,
    about: [...new Set(about)],
    mentions: found.flatMap(({ from, to: _, person: __, owns: ___, ids, ...m }) => {
      const own = stanceAt(from), one: ReadMention = { ...m, at: from, ...(own && own !== stance && !ids.some((id) => about.includes(id)) ? { stance: own } : {}) }
      return ids.length ? ids.map((id) => ({ ...one, id })) : [one]
    }),
    ...readDates(text, today),
    ...(unsure ? { unsure } : {}),
  }
}
