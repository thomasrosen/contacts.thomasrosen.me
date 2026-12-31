import { noteParser } from './markdown'
import { fold } from './text'
import { mentionsIn, withoutMarks, type MentionSign } from './writtenText'

/*
 * A recipe, or instructions for anything else: a Markdown document like any other that has a label
 * for it, usually "Rezept" or "Anleitung" (`guide` in places.ts). It can be read as Markdown or, a little prettier, as what
 * it is (components/doc/GuideView.tsx). Nothing in the text has to say so.
 *
 *   !@{p4Tn8wQ}
 *
 *   # Kürbissuppe
 *
 *   Ein paar Worte dazu.
 *
 *   Portionen: 4
 *   Dauer: 1 Stunde
 *
 *   ## Zutaten
 *
 *   - 500 g Mehl
 *
 *   ## Zubereitung
 *
 *   ### Teig kneten
 *
 *   10 Minuten kneten, dann 1 Stunde ruhen lassen.
 *
 *   !@{b3Xk9mL|So soll er aussehen}
 *
 *   ### Backen
 *   ...
 *
 *   Quelle: @{k7Rm2xP}
 *
 * - None of it has to be there: "Zutaten:" alone in a line is a heading too, lines with amounts below it are a
 *   list, and a short first line is the title.
 * - Lines of `name: value` before the first heading are details; "Quelle" (or "source"), anywhere, says
 *   where it is from. Both can also stand between two `---` at the very top, as other apps write them.
 * - The picture above the title, or the first one below it, is the cover; the first words below the title say what it
 *   is about (`topOf`).
 * - Each heading of the third level is a step, with everything that stands below it up to the next one: words, pictures
 *   (`!@{ID}`), lists, tables. Not below ingredients and tips, and not if numbered entries stand below it: those are steps
 *   themselves, everywhere, and the heading is a smaller chapter then. Steps are counted through all chapters.
 * - Lists before the first step are what one needs.
 * - Every step knows which of the needed things it names (`needsOf`).
 * - How long something takes ("20 Minuten") starts a timer (components/doc/Timers.tsx).
 *
 * Shared by the app and the server.
 */

export type GuideKind = 'recipe' | 'howto'
export type Block = { t: 'text' | 'quote'; text: string } | { t: 'media'; ids: string[]; words?: string } | { t: 'list'; items: Block[][] } | { t: 'details'; details: Detail[] } | { t: 'table'; head: string[]; rows: string[][] }
export type Step = { n: number; title?: string; blocks: Block[] }
/** What stands below one heading. */
export type Part = { title?: string; /** of the heading; 0: before the first one */ level: number; before: Block[]; steps: Step[] }
export type Detail = { label: string; value: string }
export type Guide = {
  kind: GuideKind
  title?: string
  /** it is only the first line, no heading */
  loose?: true
  /** all of them together; where they stand they are blocks of the intro */
  details: Detail[]
  /** as it is written: names, addresses, `@{ID}` */
  source?: string
  /** the first file shown before everything else */
  cover?: string
  /** everything before the first heading */
  intro: Block[]
  /** what one needs: ingredients, tools */
  needs: Part[]
  parts: Part[]
}

/** How texts from elsewhere say at their top what they are, for giving them the label; and what labels for it are called. */
const TYPE = ['art', 'type', 'typ', 'druh', 'tipo'], SOURCE = ['quelle', 'quellen', 'source', 'sources', 'zdroj', 'zdroje', 'fuente', 'fuentes', 'fonte', 'fonti']
const KINDS: Record<GuideKind, string[]> = { recipe: ['Rezept', 'Rezepte', 'Recipe', 'Recipes'], howto: ['Anleitung', 'Anleitungen', 'Instructions', 'Guide', 'Guides', 'How-to', 'Howto'] }
const FRONT = /^\uFEFF?---[^\S\n]*\n(?:([^]*?)\n)?---[^\S\n]*(?:\n|$)/
const LINE = /^\s*([^:\n]{1,40}?)\s*:\s*(.*?)\s*$/

/** What something with this name is: "Rezept", "Recipes" … */
export const guideNamed = (value: string) => (Object.keys(KINDS) as GuideKind[]).find((k) => KINDS[k].some((w) => w.toLowerCase() === value.trim().replace(/^["']|["']$/g, '').toLowerCase()))
/** The lines between the two `---` at the top of a text, and where what follows begins. */
function frontOf(text: string) {
  const m = FRONT.exec(text)
  const lines = (m?.[1] ?? '').split('\n')
  // two lines across a page with words between them are none
  return m && lines.every((l) => !l.trim() || /^\s*-|^\s+\S/.test(l) || LINE.test(l)) ? { lines, end: m[0].length } : undefined
}
/** Where the lines at the top end; 0: there are none. */
export const frontEnd = (text: string) => frontOf(text)?.end ?? 0
/** What a text says it is at its top. Only the label counts; whoever finds this gives it (documents.ts). */
export function guideKind(text: string): GuideKind | undefined {
  // nearly all texts are none
  if (!/^\uFEFF?---/.test(text)) return undefined
  for (const l of frontOf(text)?.lines ?? []) {
    const [, name, value] = LINE.exec(l) ?? []
    if (name && TYPE.includes(name.toLowerCase())) return guideNamed(value)
  }
}

// ---------------------------------------------------------------- reading it

type Node = ReturnType<typeof noteParser.parse>['topNode']
const childrenOf = (n: Node) => {
  const out: Node[] = []
  for (let c = n.firstChild; c; c = c.nextSibling) out.push(c)
  return out
}

/** Words, and the files that are shown between them. */
function wordsAndMedia(text: string, t: 'text' | 'quote'): Block[] {
  const out: Block[] = []
  let at = 0
  const put = (to: number) => {
    const words = text.slice(at, to).trim()
    if (words) out.push({ t, text: words })
  }
  for (const m of mentionsIn(text)) {
    if (!m.shown) continue
    put(m.from)
    out.push({ t: 'media', ids: m.ids, ...(m.words?.trim() ? { words: m.words.trim() } : {}) })
    at = m.to
  }
  put(text.length)
  return out
}
/** A line at the very left below an entry of a list is not part of it, although Markdown says so: that is how it looks where one writes. */
function looseList(n: Node, text: string): Block[] {
  const out: Block[] = []
  for (const item of childrenOf(n).filter((x) => x.name === 'ListItem')) {
    const blocks = blocksOf(childrenOf(item), text), last = item.lastChild, words = last?.name === 'Paragraph' ? text.slice(last.from, last.to) : '', at = /\n(?=\S)/.exec(words)?.index
    if (at !== undefined) blocks.splice(-1, 1, ...wordsAndMedia(words.slice(0, at), 'text'))
    const before = out.at(-1)
    if (before?.t === 'list') before.items.push(blocks)
    else out.push({ t: 'list', items: [blocks] })
    if (at !== undefined) out.push(...wordsAndMedia(words.slice(at + 1), 'text'))
  }
  return out
}
/** The cells of a line of a table. A `|` in a mention or after a `\\` belongs to the words. */
function cellsOf(line: string): string[] {
  const inside = mentionsIn(line), out: string[] = []
  let at = 0
  for (let i = 0; i <= line.length; i++) {
    if (i < line.length && (line[i] !== '|' || line[i - 1] === '\\' || inside.some((m) => m.from < i && i < m.to))) continue
    out.push(line.slice(at, i).trim().replaceAll('\\|', '|'))
    at = i + 1
  }
  // the signs at both ends are only a frame
  return out.slice(/^\s*\|/.test(line) ? 1 : 0, /\|\s*$/.test(line) ? -1 : undefined)
}
/** "| Menge | Zutat |", with a line of dashes below the first one. */
function tableIn(words: string): Block | undefined {
  const [head, dashes, ...rows] = words.trim().split('\n')
  if (!head?.includes('|') || !dashes?.includes('-') || !/^[\s|:-]+$/.test(dashes) || !dashes.includes('|')) return undefined
  return { t: 'table', head: cellsOf(head), rows: rows.map(cellsOf) }
}
function blocksOf(nodes: Node[], text: string): Block[] {
  return nodes.flatMap((n): Block[] => {
    if (n.name === 'BulletList' && (!n.from || text[n.from - 1] === '\n')) return looseList(n, text)
    if (n.name === 'BulletList' || n.name === 'OrderedList') return [{ t: 'list', items: childrenOf(n).filter((x) => x.name === 'ListItem').map((x) => blocksOf(childrenOf(x), text)) }]
    if (/Mark$|^HorizontalRule$/.test(n.name)) return []
    // lines of a list or quote begin with room or signs that are not part of the words
    const words = text.slice(n.from, n.to).replace(n.name === 'Blockquote' ? /^[ \t]*>[ \t]?/gm : /\n[ \t]+/g, n.name === 'Blockquote' ? '' : '\n')
    const table = n.name === 'Paragraph' ? tableIn(words) : undefined
    return table ? [table] : wordsAndMedia(words, n.name === 'Blockquote' ? 'quote' : 'text')
  })
}
/** "**Teig kneten:** 10 Minuten …": the bold words at the beginning are the name of the step, if they end with a colon or stand alone. */
const NAMED = /^\*\*([^*\n]+?)(:?)\*\*(:?)[^\S\n]*(?:\n|$|(?=\S))/
function stepOf(n: number, blocks: Block[]): Step {
  const [first, ...rest] = blocks
  const m = first?.t === 'text' ? NAMED.exec(first.text) : null
  if (first?.t !== 'text' || !m) return { n, blocks }
  const left = first.text.slice(m[0].length).trim(), alone = !left || first.text[m[0].length - 1] === '\n'
  if (!m[2] && !m[3] && !alone) return { n, blocks }
  return { n, title: m[1].trim(), blocks: [...(left ? [{ t: 'text' as const, text: left }] : []), ...rest] }
}
/** "### Schritt 2: Backen", "### 2. Backen" */
const STEP = /^(?:(?:Schritt|Step|Krok|Paso|Étape|Passo)\s*(\d+)\s*[.):–-]?|(\d+)\s*[.):])\s*(.*)$/i
const NEEDS = /zutat|ingr[eé]dien|mat[eé]ri[aáe]l|werkzeug|tool|equipment|zubehör|brauch|need|suroviny|nářadí|utensil|ustensile|outil|herramienta|attrezz/i

/** Chapters in which nothing is done: smaller headings in them are no steps. */
const ASIDE = /tipp|\btips?\b|\btipy\b|notiz|\bnotes?\b|\bnotas?\b|poznámk|hinweis|wissen|variant|variation|variac|aufbewahr|storage|nährwert|nutrition|consej|conseil|astuce|remarque|consigli/i
const isWork = (title = '') => !NEEDS.test(title) && !ASIDE.test(title)
/** Headings of the third level become steps of the chapter above them, smaller ones a part of the step they stand in. */
function headedSteps(parts: Part[]): Part[] {
  const out: Part[] = []
  let above: Part | undefined
  for (const p of parts) {
    const last = out.at(-1), step = last?.steps.at(-1)
    if (p.level < 3) out.push((above = p))
    else if (p.steps.length || !isWork(p.title) || !isWork(above?.title) || p.before.some(isCounted)) out.push(p)
    else if (p.level > 3) {
      if (step) step.blocks.push({ t: 'text', text: `**${p.title}**` }, ...p.before)
      else out.push(p)
    } else {
      // after a smaller chapter with steps of its own it goes on without a name
      const chapter = last && (last === above || !last.title) ? last : { level: 3, before: [], steps: [] }
      if (chapter !== last) out.push(chapter)
      chapter.steps.push({ n: 0, ...(p.title ? { title: p.title } : {}), blocks: p.before })
    }
  }
  return out
}

const is = (names: string[]) => (d: Detail) => names.includes(d.label.toLowerCase())
/** "Portionen: 4", also in bold; the value may still be missing. */
const DETAIL = /^(?:\*\*)?([\p{L}\p{N}][^:*\n]{0,30}?)(?:\*\*:|:\*\*|:)(?:[^\S\n]+(\S[^\n]*?))?[\s\\]*$/u
/** Longer than this is a sentence ("Wichtig: Der Teig muss ..."). */
const SHORT = 60
/** A paragraph line by line: details, and words between them. */
function detailsIn(text: string): (Detail | string)[] {
  const all = text.trim().split('\n').map((l) => {
    const x = DETAIL.exec(l.trim())
    return x && x[1].split(' ').length < 4 ? { label: x[1].trim(), value: x[2] ?? '' } : l
  })
  // several can be there to fill in; "Für den Teig:" alone, or between words, is none
  const only = all.length > 1 && all.every((d) => typeof d !== 'string')
  return all.map((d, i) => (typeof d === 'string' || is(SOURCE)(d) || (d.value ? withoutMarks(d.value).length <= SHORT : only) ? d : text.trim().split('\n')[i]))
}
/** What chapters are called: such a word alone in a line is a heading, also without any sign. */
const CHAPTER = /^(?:\*\*)?((?:Zutaten|Material|Materialien|Werkzeug|Zubehör|Ingredients|Materials|Tools|Ingredience|Suroviny|Materiál|Nářadí|Ingredientes|Materiales|Utensilios|Herramientas|Ingrédients|Matériel|Matériaux|Ustensiles|Outils|Ingredienti|Materiale|Materiali|Attrezzi)(?: (?:für|for|na|pro|para|pour|per) [^\n:*]{1,30}| ?\([^\n:*]{1,30}\))?|Zubereitung|Schritte|Anleitung|Tipps?|Notizen|Method|Directions|Instructions|Steps|Tips?|Notes|Postup|Příprava|Kroky|Návod|Tipy|Poznámky|Preparación|Elaboración|Pasos|Instrucciones|Consejos|Notas|Préparation|Étapes|Conseils?|Astuces?|Preparazione|Procedimento|Passaggi|Istruzioni|Consigli|Note)(?:\*\*:|:\*\*|\*\*|:)?[^\S\n]*$/gimu
/** "500 g Mehl" */
const COUNTED = /^\s*(?:\d|[½¼¾⅓⅔])/
/** A list of amounts, "500 g Mehl": what is needed, nothing to do. */
const isCounted = (b: Block) => b.t === 'list' && b.items.filter(([x]) => x?.t === 'text' && COUNTED.test(x.text)).length * 2 > b.items.length
/** Ingredients that are written one below the other, without the signs of a list. */
function listed(b: Block): Block[] {
  if (b.t !== 'text') return [b]
  const lines = b.text.split('\n')
  if (lines.filter((l) => COUNTED.test(l)).length * 2 < lines.length) return [b]
  const out: Block[] = []
  for (const l of lines) {
    const before = out.at(-1), text = { t: 'text' as const, text: l.trim() }
    if (/:(?:\*\*)?\s*$/.test(l)) out.push(text)
    else if (before?.t === 'list') before.items.push([text])
    else out.push({ t: 'list', items: [[text]] })
  }
  return out
}

const known = new Map<string, Guide>()
/** Reads a text as a recipe or as instructions. */
export function guideIn(text: string, kind: GuideKind): Guide {
  const key = `${kind} ${text}`, before = known.get(key)
  if (before) return before
  const guide = read(text, kind)
  if (known.size > 200) known.clear()
  known.set(key, guide)
  return guide
}
function read(raw: string, kind: GuideKind): Guide {
  const front = frontOf(raw), text = raw.slice(front?.end ?? 0).replace(CHAPTER, '\n## $1\n'), guide: Guide = { kind, details: [], intro: [], needs: [], parts: [] }
  const all = (front?.lines ?? []).flatMap((l) => {
    const [, label, value] = LINE.exec(l) ?? []
    return label && value ? [{ label, value }] : []
  })

  const isShown = (d: Detail) => !!d.value && !is(TYPE)(d) && !is(SOURCE)(d)
  let part: Part = { level: 0, before: all.some(isShown) ? [{ t: 'details', details: all.filter(isShown) }] : [], steps: [] }
  const parts = [part]
  /** what stands below a step is its own, up to the next one or the next heading */
  const add = (...blocks: Block[]) => (part.steps.at(-1)?.blocks ?? part.before).push(...blocks)
  let inHeading = false
  const nodes = childrenOf(noteParser.parse(text).topNode), line = nodes[0]?.name === 'Paragraph' ? text.slice(nodes[0].from, nodes[0].to).trim() : ''
  if (line && line.length <= SHORT && !/\n|[.!?:,]\**$|^!?@\{/.test(line) && !DETAIL.test(line) && !nodes.some((n) => /^(?:ATX|Setext)Heading1$/.test(n.name))) {
    guide.title = withoutMarks(line).replaceAll('**', '')
    guide.loose = true
    nodes.shift()
  }
  for (const n of nodes) {
    const heading = /^(?:ATX|Setext)Heading(\d)/.exec(n.name)
    if (heading) {
      const level = Number(heading[1]), marks = n.getChildren('HeaderMark'), atx = n.name.startsWith('ATX')
      const words = text.slice(atx ? marks[0].to : n.from, atx ? (marks[1]?.from ?? n.to) : marks[0].from).trim()
      inHeading = false
      if (level === 1 && !guide.title && words) {
        guide.title = withoutMarks(words)
        continue
      }
      const step = STEP.exec(words)
      if (step) {
        part.steps.push({ n: Number(step[1] ?? step[2]), ...(step[3] ? { title: step[3] } : {}), blocks: [] })
        inHeading = true
        continue
      }
      parts.push((part = { title: words, level, before: [], steps: [] }))
    } else if (n.name === 'OrderedList' && !inHeading) {
      for (const item of n.getChildren('ListItem')) {
        const typed = Number.parseInt(text.slice(item.from, item.firstChild?.to), 10) || 1, before = part.steps.at(-1)?.n ?? 0
        part.steps.push(stepOf(Math.max(typed, before + 1), blocksOf(childrenOf(item), text)))
      }
    } else {
      // on top: how much, how long; anywhere: where it is from
      const said = n.name === 'Paragraph' ? detailsIn(text.slice(n.from, n.to)) : [], details = said.filter((d) => typeof d !== 'string')
      if (details.length && (details.length === said.length && details.every(is(SOURCE)) || (parts.length < 2 && !part.steps.length))) {
        all.push(...details)
        let open: Block | undefined
        for (const d of said) {
          const before = part.before.at(-1)
          if (typeof d === 'string') {
            // lines that belong together stay one paragraph
            if (before?.t === 'text' && before === open) before.text += `\n${d}`
            else add(...wordsAndMedia(d, 'text'))
            open = part.before.at(-1)
          }
          else if (!isShown(d)) continue
          else if (before?.t === 'details') before.details.push(d)
          else add({ t: 'details', details: [d] })
        }
      } else add(...blocksOf([n], text))
    }
  }
  guide.details = all.filter(isShown)
  const source = all.filter((d) => d.value && is(SOURCE)(d)).map((d) => d.value).join(', ')
  if (source) guide.source = source

  // sections with a list before the first step are what one needs, and a heading that only stands above such ones
  const [top, ...rest] = headedSteps(parts)
  for (const p of rest) if (!p.steps.length && NEEDS.test(p.title ?? '')) p.before = p.before.flatMap(listed)
  const first = [top, ...rest].findIndex((p) => p.steps.length), hasList = (p: Part) => p.before.some((b) => b.t === 'list' || b.t === 'table')
  const early = (p: Part, i: number) => (first < 0 ? NEEDS.test(p.title ?? '') : i + 1 < first), needed = rest.map((p, i) => early(p, i) && hasList(p))
  for (let i = rest.length - 2; i >= 0; i--) if (!rest[i].before.length && early(rest[i], i) && needed[i + 1] && rest[i + 1].level > rest[i].level) needed[i] = true
  // or lists right at the beginning, without any heading, with what stands above them ("Teig:")
  const lists = top.before.flatMap((b, i) => (b.t === 'list' ? [i] : []))
  if ([top, ...rest].some((p) => p.title || p.steps.length) && !needed.includes(true) && lists.length) {
    const above = top.before[lists[0] - 1], from = above?.t === 'text' && above.text.length < 40 && !/[.!?]$/.test(above.text) ? lists[0] - 1 : lists[0]
    guide.needs.push({ level: 2, before: top.before.splice(from, lists.at(-1)! + 1 - from), steps: [] })
  }
  const cover = top.before.find((b) => b.t === 'media')
  if (cover?.t === 'media') guide.cover = cover.ids[0]
  guide.intro = top.before
  if (top.steps.length) guide.parts.push({ ...top, before: [] })
  rest.forEach((p, i) => (needed[i] ? guide.needs : guide.parts).push(p))
  guide.parts.flatMap((p) => p.steps).forEach((s, i) => (s.n = i + 1))
  return guide
}

const PORTIONS = /^(?:portion|personen|servi|serves|yield|porc|racion|comensal|personne|persone|porzion)/i
/** Its top as one reads it: what it is about, for how many, and what else is said there before the first chapter. */
export function topOf(g: Guide): { about?: string; portions?: string; details: Detail[]; rest: Block[] } {
  const words = g.intro.find((b) => b.t === 'text'), portions = g.details.find((d) => PORTIONS.test(d.label))
  const times = g.details.filter((d) => durationsIn(d.value).length)
  let cover = false
  return {
    ...(words?.t === 'text' ? { about: words.text } : {}),
    ...(portions ? { portions: portions.value } : {}),
    // one time is the whole one, which is said anyway
    details: g.details.filter((d) => d !== portions && !(times.length === 1 && d === times[0])),
    rest: g.intro.flatMap((b): Block[] => {
      if (b === words || b.t === 'details') return []
      if (b.t !== 'media' || cover) return [b]
      cover = true
      return b.ids.length > 1 ? [{ ...b, ids: b.ids.slice(1) }] : []
    }),
  }
}

/** Every file shown in it, in order. */
export function mediaInGuide(g: Guide): string[] {
  const of = (blocks: Block[]): string[] => blocks.flatMap((b) => (b.t === 'media' ? b.ids : b.t === 'list' ? b.items.flatMap(of) : []))
  const ofPart = (p: Part) => [...of(p.before), ...p.steps.flatMap((s) => of(s.blocks))]
  return [...new Set([...of(g.intro), ...g.needs.flatMap(ofPart), ...g.parts.flatMap(ofPart)])]
}
/** The files it was taken from, as "Quelle" names them. */
export const sourcesInGuide = (g: Guide): MentionSign[] => mentionsIn(g.source ?? '')

// ---------------------------------------------------------------- what a step needs

const AMOUNT = /^\s*(?:ca\.?\s*|etwa\s+|about\s+)?(?:\d+(?:[.,/]\d+)?\s?[½¼¾⅓⅔]?|[½¼¾⅓⅔])(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?(?:\s?(?:kg|g|mg|ml|cl|dl|l|cm|mm|m|el|tl|tbsp|tsp|cups?|oz|lbs?|x|×)(?![\p{L}\p{N}])\.?)?/iu
/** Words that say how much or which, never what. */
const MEASURE = new Set('pck pkg pkt packchen packung stk stuck dose dosen glas glaser becher tasse tassen zehe zehen prise prisen bund bunde scheibe scheiben blatt blatter zweig zweige handvoll schuss spritzer msp messerspitze tropfen wurfel flasche tute essloffel essloffel teeloffel el tl type typ gr grosse liter gramm kilo cup cups clove cloves slice slices pinch handful bunch can cans tin tins piece pieces tablespoon tablespoons teaspoon teaspoons small medium large fresh dried chopped ground some a an of the etwas evtl eventuell nach belieben frische frischer frisches kleine kleiner grosser ein eine einige'.split(' '))
/** What follows is no longer the name: "Mehl zum Bestäuben". */
const ENDS = new Set('zum zur fur aus vom von mit in nach bei am auf ohne for to from with in without at'.split(' '))
export type Need = { /** the line as it is written */ text: string; /** what it is called, once or twice ("Salz und Pfeffer") */ names: string[]; /** linked with */ ids: string[]; /** only what it is, without the amount, with its links */ short: string }

/** What a line of ingredients or material names: "2 große Zwiebeln, gehackt" is "Zwiebeln". */
export function namesOfNeed(line: string): string[] {
  const [first, ...more] = line.replace(/\([^)]*\)?/g, ' ').split(/[,;:–]\s+/)
  // "130 g Zucker, 1 Pck. Vanillezucker", but not "2 Zwiebeln, fein gehackt"
  return [first, ...more.filter((x) => /^[\d½¼¾⅓⅔]/.test(x))].flatMap(namesIn)
}
function namesIn(line: string): string[] {
  const plain = line.replace(AMOUNT, ' ')
  // German writes them with a capital, other languages do not
  const german = plain.split(/\s+/).some((w) => /^\p{Lu}/u.test(w) && !MEASURE.has(fold(w).replace(/\./g, '')))
  return plain.split(/\s+(?:und|oder|and|or)\s+|\/|\+|&/).flatMap((part) => {
    const out: string[] = []
    for (const w of part.trim().split(/\s+/)) {
      const key = fold(w).replace(/[^\p{L}\p{N}-]/gu, '')
      if (!key || /^\d/.test(key) || MEASURE.has(key)) {
        if (out.length) break
        continue
      }
      if (out.length && ENDS.has(key)) break
      // "Crème fraîche"
      if (german && !/^\p{Lu}/u.test(w) && !(out.length && /[éèêîçâ]/.test(w))) {
        if (out.length) break
        continue
      }
      out.push(w.replace(/[.!?]+$/, ''))
    }
    const name = out.join(' ')
    return name.length > 1 ? [name] : []
  })
}
/** Everything that is needed, line by line. */
export function needsIn(g: Guide): Need[] {
  const rowsOf = (b: Block): Block[][] => (b.t === 'list' ? b.items : b.t === 'table' ? b.rows.map((cells) => [{ t: 'text', text: cells.join(' ') }]) : [])
  return g.needs.flatMap((p) => p.before).flatMap(rowsOf).flatMap(([first]) => {
    if (first?.t !== 'text') return []
    const text = first.text.split('\n')[0]
    const links = mentionsIn(text), names = namesOfNeed(withoutMarks(text))
    return [{ text, names, ids: links.flatMap((m) => m.ids), short: links.map((m) => text.slice(m.from, m.to)).join(', ') || names.join(', ') || text }]
  })
}
/** Without the ending: "Zwiebeln" is "Zwiebel". */
const bare = (w: string) => fold(w).replace(/(?<=.{3})(?:en|er|n|e|s)$/, '')
const WORDS_IN = /[\p{L}\p{N}]+/gu
/** How well a word of a step fits a needed thing: 3 it is called exactly so, 2 one of its words, 1 the end of one ("Brühe" for "Gemüsebrühe"). */
function fits(word: string, n: Need): number {
  const w = bare(word)
  let best = 0
  for (const name of n.names) {
    const parts = (name.match(WORDS_IN) ?? []).map(bare)
    if (parts.length === 1 && parts[0] === w) return 3
    if (parts.includes(w)) best = 2
    else if (!best && (w.length > 3 || w === 'ol') && parts.some((p) => p.length > w.length + 1 && p.endsWith(w))) best = 1
  }
  return best
}
/** Everything that is said in some blocks. */
const said = (blocks: Block[]): string => blocks.map((b) => (b.t === 'list' ? b.items.map(said).join(' ') : b.t === 'table' ? [b.head, ...b.rows].flat().join(' ') : b.t === 'media' ? (b.words ?? '') : b.t === 'details' ? '' : b.text)).join(' ')
/** How much of it, at the beginning of a line: "500 g " of "500 g Mehl". */
export const amountIn = (line: string) => AMOUNT.exec(line)?.[0] ?? ''
/** Which of the needed things a step names, in their order. */
export function needsOf(step: Step, all: Need[]): Need[] {
  const raw = `${step.title ?? ''} ${said(step.blocks)}`, ids = new Set(mentionsIn(raw).flatMap((m) => m.ids)), text = withoutMarks(raw), found = new Set(all.filter((n) => n.ids.some((id) => ids.has(id))))
  // where the names have a capital, "öl" in the middle of a sentence is no oil
  const capital = all.some((n) => n.names.some((x) => /^\p{Lu}/u.test(x)))
  for (const [word] of text.matchAll(WORDS_IN)) {
    if (word.length < 2 || (capital && !/^\p{Lu}/u.test(word))) continue
    const how = all.map((n) => fits(word, n)), best = Math.max(0, ...how)
    if (best) all.forEach((n, i) => how[i] === best && found.add(n))
  }
  return all.filter((n) => found.has(n))
}

// ---------------------------------------------------------------- looking for something in it

/** Where something stands in a guide, as `data-place` says it: "top", "needs 0", "part 1", "step 3". */
export const placeOf = { needs: (i: number) => `needs ${i}`, part: (i: number) => `part ${i}`, step: (s: Step) => `step ${s.n}` }
/** `need`: the needed thing it is found by; `text`: the words around what was looked for. */
export type GuideFind = { place: string; step?: Step; title?: string; need?: Need; text?: string }
const STEP_NO = /^(?:(?:schritt|step|krok|paso|etape|passo)\s*)?(\d+)$/, STEP_WORD = /^(?:schritte?|steps?|krok[yu]?|pasos?|etapes?|pass[oi])$/
/** The words around a find, at most so many letters. */
function around(text: string, words: string): string | undefined {
  const plain = withoutMarks(text).replace(/\*\*|\s+/g, (x) => (x === '**' ? '' : ' ')).trim(), at = fold(plain).indexOf(words)
  if (at < 0) return undefined
  const from = at < 30 ? 0 : plain.indexOf(' ', at - 24) + 1
  return `${from ? '… ' : ''}${plain.slice(from, from + 90)}${plain.length > from + 90 ? ' …' : ''}`
}
/** A step by its number, something needed with every step that takes it, and words wherever they stand, the best first. */
export function findInGuide(g: Guide, query: string): GuideFind[] {
  const words = fold(query).trim(), steps = g.parts.flatMap((p) => p.steps), out = new Map<string, GuideFind>()
  const add = (f: GuideFind) => out.has(f.place) || out.set(f.place, f), ofStep = (step: Step, more: Partial<GuideFind> = {}) => add({ place: placeOf.step(step), step, ...more })
  const no = STEP_NO.exec(words)?.[1]
  if (no) steps.filter((s) => s.n === Number(no)).forEach((s) => ofStep(s))
  if (STEP_WORD.test(words)) steps.forEach((s) => ofStep(s))
  if (words.length < 2 || no) return [...out.values()]
  const starts = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(words)) || (words.length > 3 && fold(text).includes(words))
  const all = needsIn(g), wanted = all.filter((n) => starts(withoutMarks(n.text)))
  g.needs.forEach((p, i) => {
    const need = needsIn({ ...g, needs: [p] }).find((n) => wanted.some((w) => w.text === n.text))
    if (need) add({ place: placeOf.needs(i), title: p.title, need })
  })
  for (const s of steps) {
    const need = needsOf(s, all).find((n) => wanted.includes(n))
    if (need) ofStep(s, { need })
  }
  for (const s of steps) if (starts(withoutMarks(s.title ?? ''))) ofStep(s)
  if (words.length < 3) return [...out.values()]
  for (const s of steps) {
    const text = around(said(s.blocks), words)
    if (text) ofStep(s, { text })
  }
  g.parts.forEach((p, i) => {
    const text = around(said(p.before), words)
    if (text || starts(withoutMarks(p.title ?? ''))) add({ place: placeOf.part(i), title: p.title, text })
  })
  return [...out.values()]
}

// ---------------------------------------------------------------- how long something takes

/** "10 bis 15 Minuten" lasts `seconds` to `most`. */
export type Duration = { from: number; to: number; seconds: number; most?: number }
const HOUR = String.raw`(?:stunden?|std\.?|hours?|hrs?\.?|hodin[auy]?|hod\.?|horas?|heures?|or[ae]|h)`, MIN = String.raw`(?:minuten?|min\.?|minutes?|mins?\.?|minut[auy]?|minutos?|minut[oi])`, SEC = String.raw`(?:sekunden?|sek\.?|seconds?|secs?\.?|sekund[auy]?|segundos?|secondes?|second[oi])`
const N = String.raw`(?:\d+[\s\u202f]?[½¼¾]|\d+(?:[.,]\d+)?|[½¼¾]|(?:eine?[rn]?|an?|one|jedn[au]|una?|une)(?=\s)|(?:zwei|drei|vier|fünf|zehn|two|three|four|five|ten|dvě|tři|čtyři|pět|deset|dos|tres|cuatro|cinco|diez|deux|trois|quatre|cinq|dix|due|tre|quattro|cinque|dieci)(?=\s)|anderthalb|eineinhalb)`
const DURATION = new RegExp(
  String.raw`(?<![\p{L}\p{N}:.,/])(?:(?<clock>\d{1,2}:[0-5]\d)\s*(?:stunden?|std\.?|hours?|hodin[ay]?|horas?|heures?|ore)|(?<half>(?:eine\s+|ein\s+)?(?:halbe[nr]?\s+stunde|dreiviertelstunde|viertelstunde)|half\s+an?\s+hour|(?:a\s+)?quarter\s+of\s+an\s+hour|půl\s+hodiny|čtvrt\s*hodiny|media\s+hora|(?:un\s+)?cuarto\s+de\s+hora|(?:une\s+)?demi-heure|(?:un\s+)?quart\s+d['’]heure|mezz['’]?\s?ora|(?:un\s+)?quarto\s+d['’]ora)|(?<a>${N})(?:\s*(?:-|–|—|bis(?:\s+zu)?|to|oder|or|až|nebo|a|o|à|ou)\s*(?<b>${N}))?[\s\u202f-]*(?:(?<h>${HOUR})(?:\s*(?:und|and|et|a|y|e|,)?\s*(?<hm>${N})\s*${MIN})?|(?<m>${MIN})(?:\s*(?:und|and|et|a|y|e|,)?\s*(?<ms>${N})\s*${SEC})?|(?<s>${SEC})))(?![\p{L}\p{N}])`,
  'giu',
)
const WORDS: Record<string, number> = { zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, five: 5, zehn: 10, ten: 10, dvě: 2, tři: 3, čtyři: 4, pět: 5, deset: 10, dos: 2, tres: 3, cuatro: 4, cinco: 5, diez: 10, deux: 2, trois: 3, quatre: 4, cinq: 5, dix: 10, due: 2, tre: 3, quattro: 4, cinque: 5, dieci: 10, anderthalb: 1.5, eineinhalb: 1.5, '½': 0.5, '¼': 0.25, '¾': 0.75 }
const amount = (s: string): number => {
  const w = s.toLowerCase()
  if (WORDS[w]) return WORDS[w]
  const part = WORDS[w.at(-1)!]
  if (part) return Number.parseInt(w, 10) + part
  return /^\d/.test(w) ? Number(w.replace(',', '.')) : 1
}
/** Longer than two days nobody waits for with a timer. */
const LONGEST = 48 * 3600
/** Every time span in a text. A time of day ("8 Uhr") or a spot in a recording ("1:12") is none. */
export function durationsIn(text: string): Duration[] {
  return [...text.matchAll(DURATION)].flatMap((m) => {
    const g = m.groups!, half = g.half?.toLowerCase()
    let seconds: number, most: number | undefined
    if (g.clock) seconds = g.clock.split(':').reduce((n, x) => n * 60 + Number(x), 0) * 60
    else if (half) seconds = (/dreiviertel/.test(half) ? 45 : /viertel|quarter|čtvrt|cuarto|quart/.test(half) ? 15 : 30) * 60
    else {
      const unit = g.h ? 3600 : g.m ? 60 : 1
      const more = g.hm ? amount(g.hm) * 60 : g.ms ? amount(g.ms) : 0
      seconds = amount(g.a) * unit + (g.b ? 0 : more)
      if (g.b) most = amount(g.b) * unit + more
    }
    seconds = Math.round(seconds)
    if (seconds <= 0 || seconds > LONGEST) return []
    // the dot at the end of a sentence is not part of "Min."
    const to = m.index + m[0].length
    return [{ from: m.index, to, seconds, ...(most && most > seconds ? { most: Math.round(most) } : {}) }]
  })
}
const TOTAL = /gesamt|insgesamt|^(?:zeit|dauer|time|čas|doba|tiempo|duración|temps|durée|tempo|durata)$|total|celkem|celkov|totale/i
/** How long all of it takes, in seconds: as it says itself, else what its details say together. */
export function guideTime(g: Guide): number | undefined {
  const times = g.details.flatMap((d) => {
    const [t] = durationsIn(d.value)
    return t ? [{ all: TOTAL.test(d.label), seconds: t.most ?? t.seconds }] : []
  })
  return times.find((t) => t.all)?.seconds ?? (times.reduce((n, t) => n + t.seconds, 0) || undefined)
}
