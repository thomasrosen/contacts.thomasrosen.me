import type { ReadMention } from './factRead'

/*
 * Who has to do with whom, as a sentence says it: "Thomas hat ein Kind namens Peter", "Annas
 * Bruder Jonas", "Lea arbeitet bei Radwerk". An AI finds more of them (aiTasks.ts); these rules do
 * the usual ones at once and offline. They know no names: the words around one say what it is.
 */

/** What somebody can be to somebody: `a` is the child, the parent, … of `b`; or where they belong. */
export const RELATIONS = ['child', 'parent', 'sibling', 'partner', 'friend', 'relative', 'colleague', 'knows', 'works-at', 'worked-at', 'member-of', 'volunteers-at', 'founded', 'lives-in'] as const
export type RelationKind = (typeof RELATIONS)[number]
export const isRelation = (k: string): k is RelationKind => (RELATIONS as readonly string[]).includes(k)
/** The words from a letter of the sentence on, a thing by its id, or 'me': whoever wrote it. */
export type End = number | string
export type Relation = { a: End; kind: RelationKind; b: End }
/** What a name in a sentence belongs to. */
export type NameKind = 'person' | 'org' | 'place'

type At = { from: number; to: number }
type Found = At & Pick<ReadMention, 'words' | 'ask' | 'many'> & { person?: boolean }
export type NewName = At & { words: string; name: string; kind: NameKind }

const NAME = '\\p{Lu}[\\p{L}\\p{N}]*(?:-\\p{Lu}[\\p{L}]*)*'
const NAMES = `[„"“]?(${NAME}(?: ${NAME}){0,2})`
const R = (src: string, flags = 'gu') => new RegExp(src, flags)

/** `x` is the …: what somebody is to the one it is said of. */
const NOUNS: [RelationKind, string][] = [
  ['child', 'Kind|Kinder|Kindern|Sohn|Söhne|Söhnen|Tochter|Töchter|Töchtern|Baby|Stiefsohn|Stieftochter|Adoptivsohn|Adoptivtochter'],
  ['parent', 'Mutter|Mutti|Mama|Vater|Vati|Papa|Elternteil|Eltern'],
  ['sibling', '(?:Halb|Zwillings)?(?:[Bb]ruder|[Bb]rüder|[Bb]rüdern|[Ss]chwester|[Ss]chwestern)|Geschwister'],
  ['partner', '(?:Ehe|Lebens)?(?:[Mm]ann|[Ff]rau|[Pp]artner|[Pp]artnerin)|Verlobter?|Verlobten'],
  ['relative', '(?:Groß|Ur)?(?:[Tt]ante|[Oo]nkel|[Mm]utter|[Vv]ater|[Ee]ltern)|Oma|Omi|Opa|Cousin|Cousine|Cousins|Cousinen|Neffen?|Nichten?|Enkel(?:in|sohn|tochter|kind|kinder)?|Schwieger\\p{L}+|Schwager|Schwägerin'],
  ['friend', '\\p{L}*[Ff]reund(?:in|e|en|innen)?|Kumpels?'],
  ['colleague', '\\p{L}*[Kk]olleg(?:e|en|in|innen)'],
  ['knows', 'Nachbar(?:in|n)?|Mitbewohner(?:in)?|Bekannte[rn]?'],
]
const nounOf = (w: string) => NOUNS.find(([, words]) => R(`^(?:${words})$`, 'u').test(w))?.[0]
const NOUN = `(?<!\\p{L})(${NOUNS.map(([, w]) => w).join('|')})(?!\\p{L})`
const ORG = '(?:Firma|Unternehmen|Verein|Organisation|Schule|Uni|Universität|Hochschule|Band|Startup|Start-up|Partei|Agentur|Praxis|Klinik|Bank|Kanzlei|Stiftung|Verlag|Behörde|Chor|Orchester|Bäckerei|Werkstatt)'
/** How a name is brought in: "namens Peter", "heißt Peter", ", der Peter heißt" goes to the AI. */
const CALLED = '(?: (?:namens|mit (?:dem )?(?:Vor)?[Nn]amen|genannt|heißt|heißen|hieß|hießen)[: ]|,? (?:und )?(?:er|sie|es) heißt |: )'
const AND = `(?:(?:, | und | & )${NAMES})?`
const LINK = '(?:de[rmns]|die|das|dem|einer|einem|einen|ein|eine)'

const REFERS: [RelationKind, NameKind, RegExp][] = [
  ['worked-at', 'org', R(`(?<!\\p{L})(?:arbeitete|jobbte|(?:hat|habe|haben)(?= [^.,;]*gearbeitet)|war angestellt) (?:[^.,;]*? )?bei (?:${LINK} )?(?:${ORG} )?${NAMES}`)],
  ['works-at', 'org', R(`(?<!\\p{L})(?:arbeite[tn]?|jobb[et]n?|angestellt) (?:[^.,;]*? )?bei (?:${LINK} )?(?:${ORG} )?${NAMES}`)],
  ['member-of', 'org', R(`(?<!\\p{L})(?:Mitglied) (?:bei|von|in|im) (?:${LINK} )?(?:${ORG} )?${NAMES}`)],
  ['volunteers-at', 'org', R(`(?<!\\p{L})(?:engagiert|engagiere) (?:sich|mich) (?:[^.,;]*? )?bei (?:${LINK} )?(?:${ORG} )?${NAMES}`)],
  ['founded', 'org', R(`(?<!\\p{L})(?:gründete|hat) (?:[^.,;]*? )?(?:${ORG}) ${NAMES}(?= gegründet|[.!]?$)`)],
  ['lives-in', 'place', R(`(?<!\\p{L})(?:wohn(?:t|e|en)|leb(?:t|e|en)) (?:(?!früher|nicht)[^.,;]*? )?in ${NAMES}`)],
]
const TOGETHER: [RelationKind, string][] = [['partner', 'verheiratet|verlobt|zusammen|liiert'], ['friend', 'befreundet'], ['relative', 'verwandt']]

/**
 * `found`: people and organisations that are known already. `whose`: whom "mein", "sein" … before a
 * place in the sentence means. Gives new names, and the relations by where the words stand.
 */
export function findRelations(text: string, found: Found[], whose: (at: number) => End | undefined, notName: (w: string) => boolean): { names: NewName[]; relations: Relation[] } {
  const names: NewName[] = [], relations: Relation[] = []
  const all = (): Found[] => [...found, ...names.map((n) => ({ ...n, person: n.kind === 'person' }))].sort((a, b) => a.from - b.from)
  /** Whoever or whatever a name from `from` on is: known, or new. `whole`: said to be a name, so "Eva Sommer" is not about the summer. */
  const at = (from: number, words: string, kind: NameKind, whole = false): number | undefined => {
    const known = all().find((f) => f.from < from + words.length && f.to > from)
    if (known) return known.from
    const parts = words.split(' ')
    while (!whole && parts.length && notName(parts.at(-1)!)) parts.pop()
    if (!parts.length || notName(parts[0])) return undefined
    const name = parts.join(' ')
    names.push({ from, to: from + name.length, words: name, name, kind })
    return from
  }
  const relate = (a: End | undefined, kind: RelationKind, b: End | undefined) => {
    if (a !== undefined && b !== undefined && a !== b && !relations.some((r) => r.a === a && r.b === b)) relations.push({ a, kind, b })
  }
  const people = () => all().filter((f) => f.person && !f.many)
  /** Who is meant before a place: the one the sentence is about. */
  const subject = (before: number) => people().find((f) => f.to <= before)

  for (const m of text.matchAll(R(NOUN))) {
    const from = m.index, to = from + m[0].length, kind = nounOf(m[1])
    if (!kind) continue
    const pre = text.slice(0, from), post = text.slice(to)
    // whose: "Annas Bruder", "mein Bruder", "der Bruder von Anna", else "Anna hat einen Bruder"
    const owner = people().find((f) => f.to <= from && /^['’]? (?:(?!und |mit )\p{Ll}+ )?$/u.test(text.slice(f.to, from)) && !/^(?:sein|ihr|er|sie)/i.test(f.words))
    const von = /^ von (?=\p{Lu}|mir)/u.exec(post)
    const of = von ? (post.startsWith(' von mir') ? 'me' : people().find((f) => f.from === to + von[0].length)?.from) : undefined
    const has = /(?<!\p{L})(?:hat|habe|haben|hatte|bekam|bekommt|hat eine|bekommen)(?: [^.,;]*)?$/iu.test(pre) ? subject(from) : undefined
    const by = owner?.from ?? of ?? whose(from) ?? has?.from
    if (by === undefined) continue
    const rest = von && of !== undefined ? post.slice(von[0].length) : post
    const skipped = post.length - rest.length + (von && of !== undefined ? (/^(?:mir|\p{Lu}[\p{L}-]*(?: \p{Lu}[\p{L}-]*)*)/u.exec(rest)?.[0].length ?? 0) : 0)
    // "… Bruder Jonas", "… Kinder namens Max und Lea", "… Bruder heißt Jonas", "… Bruder ist Jonas"
    const tail = post.slice(skipped), named = R(`^(?:${CALLED}| )${NAMES}${AND}`, 'u').exec(tail)
    if (named) {
      let pos = to + skipped
      for (const w of [named[1], named[2]].filter(Boolean)) {
        const start = text.indexOf(w, pos)
        pos = start + w.length
        relate(at(start, w, 'person', !tail.startsWith(` ${named[1]}`)), kind, by)
      }
    } else {
      // "Jonas ist der Bruder von Anna", "Peter ist mein Sohn"
      const is = R(`${NAMES} (?:ist|war|wird|wurde) (?:[^.,;]* )?$`, 'u').exec(pre)
      if (is) relate(at(is.index + is[0].indexOf(is[1]), is[1], 'person'), kind, by)
    }
  }
  for (const [kind, words] of TOGETHER) {
    for (const m of text.matchAll(R(`(?<!\\p{L})mit ${NAMES} (?:[^.,;]{0,30} )?(?:${words})(?!\\p{L})|(?<!\\p{L})(?:${words}) mit ${NAMES}`))) {
      const w = m[1] ?? m[2], from = m.index + m[0].indexOf(w)
      relate(subject(m.index)?.from, kind, at(from, w, 'person'))
    }
    const both = R(`^${NAMES} und ${NAMES} (?:sind|waren) (?:[^.,;]* )?(?:${words})(?!\\p{L})`, 'u').exec(text)
    if (both) relate(at(text.indexOf(both[1]), both[1], 'person'), kind, at(text.indexOf(both[2], both[1].length), both[2], 'person'))
  }
  for (const [kind, what, is] of REFERS)
    for (const m of text.matchAll(is)) {
      const who = subject(m.index)
      // "arbeitet bei Anna": that is no organisation
      const to = at(m.index + m[0].lastIndexOf(m[1]), m[1], what)
      if (to !== undefined && !people().some((f) => f.from === to)) relate(who?.from, kind, to)
    }
  // "eine Firma namens Radwerk"
  for (const m of text.matchAll(R(`(?<!\\p{L})${ORG}(?: namens| mit (?:dem )?Namen| heißt)? ${NAMES}`))) at(m.index + m[0].lastIndexOf(m[1]), m[1], 'org')
  return { names, relations }
}

/** Somebody or something that is marked in a sentence. */
type Marked = At & { kind: NameKind | 'thing' | ''; many?: boolean }
const PLACED: Partial<Record<RelationKind, NameKind>> = { 'works-at': 'org', 'worked-at': 'org', 'member-of': 'org', 'volunteers-at': 'org', founded: 'org', 'lives-in': 'place' }

/**
 * The same from labels an AI put on the words ("Kind": child, "arbeitet": works-at): who is meant by
 * them follows from where they stand. `whose`: whom a possessive before the word means.
 */
export function matchRelations(text: string, marked: Marked[], labels: (At & { kind: string })[], whose: (at: number) => End | undefined): Relation[] {
  const out: Relation[] = []
  const people = marked.filter((m) => m.kind === 'person' && !m.many).sort((a, b) => a.from - b.from)
  const add = (a: End | undefined, kind: RelationKind, b: End | undefined) => a !== undefined && b !== undefined && a !== b && out.push({ a, kind, b })
  /** "Annas Mutter besucht Lea": with another verb between them, it is not about her. */
  const apart = (from: number, to: number) => /[;.!?]\s/.test(text.slice(from, to)) || labels.some((l) => !isRelation(l.kind) && l.from >= from && l.to <= to && !/^(?:heiß|hieß|ist$|sind$|war)/iu.test(text.slice(l.from, l.to)))
  const is = (from: number, to: number) => /^ (?:ist|sind|war|waren|wird|wurde)(?: \p{Ll}+)* $/u.test(text.slice(from, to))
  for (const { from, to, kind } of labels) {
    if (!isRelation(kind)) continue
    const before = people.filter((p) => p.to <= from), after = people.filter((p) => p.from >= to)
    const what = PLACED[kind]
    if (what) {
      const places = marked.filter((m) => m.kind === what)
      const near = before.find((p) => !/[,;.!?]\s/.test(text.slice(p.to, from))) ?? before.at(-1) ?? after[0]
      add(near?.from, kind, (places.find((p) => p.from >= to) ?? places.findLast((p) => p.to <= from))?.from)
      continue
    }
    const owner = before.findLast((p) => /^['’]? (?:(?!und |mit )\p{Ll}+ )?$/u.test(text.slice(p.to, from)))
    const of = after.find((p) => /^ (?:von|mit) $/u.test(text.slice(to, p.from)))
    const others = after.filter((p) => p !== of), by = owner?.from ?? of?.from ?? whose(from)
    const named = others.length && !apart(of?.to ?? to, others[0].from) ? [others[0], ...listed(text, others)] : []
    if (by !== undefined) {
      // "Annas Bruder Jonas", "Jonas ist Annas Bruder"
      for (const t of named.length ? named : before.filter((p) => p.from !== by && is(p.to, owner?.from ?? from)).slice(0, 1)) add(t.from, kind, by)
    } else if (before.length) {
      for (const t of named) add(t.from, kind, before[0].from)
      // "Anna und Ben sind verheiratet"
      if (!named.length && before.length === 2 && kind !== 'child' && kind !== 'parent') add(before[0].from, kind, before[1].from)
    }
  }
  return out
}
/** Those named together with the first one: "Max, Lea und Tim". */
function listed(text: string, list: Marked[]) {
  const out: Marked[] = []
  for (let i = 1; i < list.length && /^(?:, | und | & )$/u.test(text.slice(list[i - 1].to, list[i].from)); i++) out.push(list[i])
  return out
}
