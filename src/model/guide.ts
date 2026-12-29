import { noteParser } from './markdown'
import { mentionsIn, withoutMarks, type MentionSign } from './writtenText'

/*
 * A recipe, or instructions for anything else: a Markdown document like any other that says so at
 * its top. It is written as Markdown and read as what it is (components/doc/GuideView.tsx).
 *
 *   ---
 *   Art: Rezept
 *   Portionen: 4
 *   Backen: 25 Minuten
 *   Quelle: @{k7Rm2xP}
 *   ---
 *
 *   Ein paar Worte dazu.
 *
 *   !@{p4Tn8wQ}
 *
 *   ## Zutaten
 *
 *   - 500 g Mehl
 *
 *   ## Zubereitung
 *
 *   1. **Teig kneten:** 10 Minuten kneten, dann 1 Stunde ruhen lassen.
 *      !@{b3Xk9mL|So soll er aussehen}
 *   2. ...
 *
 * - Between the two `---` stand lines of `name: value`. "Art" (or "type") makes it a guide, "Quelle"
 *   (or "source") says where it is from; all others are shown as they are.
 * - Lists before the first step are what one needs. Each numbered entry is a step, with everything
 *   that belongs to it: words, pictures (`!@{ID}`), lists. A heading like "### Schritt 1: Teig" is one too.
 * - How long something takes ("20 Minuten") starts a timer (components/doc/Timers.tsx).
 *
 * Shared by the app and the server.
 */

export type GuideKind = 'recipe' | 'howto'
export type Block = { t: 'text' | 'quote'; text: string } | { t: 'media'; ids: string[]; words?: string } | { t: 'list'; items: Block[][] }
export type Step = { n: number; title?: string; blocks: Block[] }
/** What stands below one heading. */
export type Part = { title?: string; /** of the heading; 0: before the first one */ level: number; before: Block[]; steps: Step[]; after: Block[] }
export type Detail = { label: string; value: string }
export type Guide = {
  kind: GuideKind
  title?: string
  details: Detail[]
  /** as it is written: names, addresses, `@{ID}` */
  source?: string
  /** the first picture before everything else */
  cover?: string
  coverWords?: string
  intro: Block[]
  /** what one needs: ingredients, tools */
  needs: Part[]
  parts: Part[]
}

/** What can be written; the first is what the app writes, German or English. */
const TYPE = ['art', 'type', 'typ'], SOURCE = ['quelle', 'quellen', 'source', 'sources']
const KINDS: Record<GuideKind, string[]> = { recipe: ['Rezept', 'Recipe'], howto: ['Anleitung', 'Instructions', 'Guide', 'How-to', 'Howto'] }
const FRONT = /^\uFEFF?---[^\S\n]*\n(?:([^]*?)\n)?---[^\S\n]*(?:\n|$)/
const LINE = /^\s*([^:\n]{1,40}?)\s*:\s*(.*?)\s*$/

const kindOf = (value: string) => (Object.keys(KINDS) as GuideKind[]).find((k) => KINDS[k].some((w) => w.toLowerCase() === value.replace(/^["']|["']$/g, '').toLowerCase()))
/** The lines between the two `---` at the top of a text, and where what follows begins. */
function frontOf(text: string) {
  const m = FRONT.exec(text)
  return m ? { lines: (m[1] ?? '').split('\n'), end: m[0].length } : undefined
}
/** Where the lines at the top end; 0: there are none. */
export const frontEnd = (text: string) => frontOf(text)?.end ?? 0
/** What sort of guide a text says it is. */
export function guideKind(text: string): GuideKind | undefined {
  // nearly all texts are none
  if (!/^\uFEFF?---/.test(text)) return undefined
  for (const l of frontOf(text)?.lines ?? []) {
    const [, name, value] = LINE.exec(l) ?? []
    if (name && TYPE.includes(name.toLowerCase())) return kindOf(value)
  }
}
/** The same text as a guide of that kind, or as none. Everything else at its top stays. */
export function withKind(text: string, kind: GuideKind | null, english = false): string {
  const front = frontOf(text), lines = (front?.lines ?? []).filter((l) => l.trim() && !TYPE.includes(LINE.exec(l)?.[1].toLowerCase() ?? '')), rest = text.slice(front?.end ?? 0)
  if (kind) lines.unshift(`${english ? 'Type' : 'Art'}: ${KINDS[kind][english ? 1 : 0]}`)
  return lines.length ? `---\n${lines.join('\n')}\n---\n${front ? rest : `\n${rest}`}` : rest.replace(/^\n+/, '')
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
function blocksOf(nodes: Node[], text: string): Block[] {
  return nodes.flatMap((n): Block[] => {
    if (n.name === 'BulletList' || n.name === 'OrderedList') return [{ t: 'list', items: childrenOf(n).filter((x) => x.name === 'ListItem').map((x) => blocksOf(childrenOf(x), text)) }]
    if (/Mark$|^HorizontalRule$/.test(n.name)) return []
    // lines of a list or quote begin with room or signs that are not part of the words
    const words = text.slice(n.from, n.to).replace(n.name === 'Blockquote' ? /^[ \t]*>[ \t]?/gm : /\n[ \t]+/g, n.name === 'Blockquote' ? '' : '\n')
    return wordsAndMedia(words, n.name === 'Blockquote' ? 'quote' : 'text')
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
const STEP = /^(?:(?:Schritt|Step)\s*(\d+)\s*[.):–-]?|(\d+)\s*[.):])\s*(.*)$/i
const NEEDS = /zutat|ingredient|material|werkzeug|tool|equipment|zubehör|brauch|need/i

const known = new Map<string, Guide | undefined>()
/** Reads a text; undefined: it is no guide. */
export function guideIn(text: string): Guide | undefined {
  const kind = guideKind(text)
  if (!kind) return undefined
  if (known.has(text)) return known.get(text)
  const guide = read(text, kind)
  if (known.size > 200) known.clear()
  known.set(text, guide)
  return guide
}
function read(raw: string, kind: GuideKind): Guide {
  const front = frontOf(raw)!, text = raw.slice(front.end)
  const all = front.lines.flatMap((l) => {
    const [, label, value] = LINE.exec(l) ?? []
    return label && value ? [{ label, value }] : []
  })
  const is = (names: string[]) => (d: Detail) => names.includes(d.label.toLowerCase())
  const guide: Guide = { kind, details: all.filter((d) => !is(TYPE)(d) && !is(SOURCE)(d)), intro: [], needs: [], parts: [] }
  const source = all.filter(is(SOURCE)).map((d) => d.value).join(', ')
  if (source) guide.source = source

  let part: Part = { level: 0, before: [], steps: [], after: [] }
  const parts = [part]
  /** what stands behind the last step: its own as long as another one follows, else what comes after all of them */
  let open: Node[] = []
  const settle = (more: boolean) => {
    const last = part.steps.at(-1), blocks = blocksOf(open, text)
    open = []
    if (!last) return void part.before.push(...blocks)
    // a picture right behind a step shows that step
    const own = more ? blocks.length : blocks.findIndex((b) => b.t !== 'media')
    last.blocks.push(...blocks.slice(0, own < 0 ? blocks.length : own))
    if (own >= 0) part.after.push(...blocks.slice(own))
  }
  let inHeading = false
  for (const n of childrenOf(noteParser.parse(text).topNode)) {
    const heading = /^(?:ATX|Setext)Heading(\d)/.exec(n.name)
    if (heading) {
      const level = Number(heading[1]), marks = n.getChildren('HeaderMark'), atx = n.name.startsWith('ATX')
      const words = text.slice(atx ? marks[0].to : n.from, atx ? (marks[1]?.from ?? n.to) : marks[0].from).trim()
      settle(inHeading)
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
      parts.push((part = { title: words, level, before: [], steps: [], after: [] }))
    } else if (n.name === 'OrderedList' && !inHeading) {
      settle(true)
      for (const item of n.getChildren('ListItem')) {
        const typed = Number.parseInt(text.slice(item.from, item.firstChild?.to), 10) || 1, before = part.steps.at(-1)?.n ?? 0
        part.steps.push(stepOf(Math.max(typed, before + 1), blocksOf(childrenOf(item), text)))
      }
    } else open.push(n)
  }
  settle(inHeading)

  // sections with a list before the first step are what one needs, and a heading that only stands above such ones
  const [top, ...rest] = parts, first = parts.findIndex((p) => p.steps.length), hasList = (p: Part) => p.before.some((b) => b.t === 'list')
  const early = (p: Part, i: number) => (first < 0 ? NEEDS.test(p.title ?? '') : i + 1 < first), needed = rest.map((p, i) => early(p, i) && hasList(p))
  for (let i = rest.length - 2; i >= 0; i--) if (!rest[i].before.length && early(rest[i], i) && needed[i + 1] && rest[i + 1].level > rest[i].level) needed[i] = true
  // or a list right at the beginning, without any heading
  if (first >= 0 && !needed.includes(true) && hasList(top)) {
    guide.needs.push({ level: 2, before: top.before.filter((b) => b.t === 'list'), steps: [], after: [] })
    top.before = top.before.filter((b) => b.t !== 'list')
  }
  const cover = top.before.find((b) => b.t === 'media')
  if (cover?.t === 'media') {
    guide.cover = cover.ids[0]
    if (cover.words) guide.coverWords = cover.words
  }
  guide.intro = top.before.filter((b) => b !== cover)
  if (top.steps.length) guide.parts.push({ ...top, before: [] })
  rest.forEach((p, i) => (needed[i] ? guide.needs : guide.parts).push(p))
  return guide
}

/** Every file shown in it, in order. */
export function mediaInGuide(g: Guide): string[] {
  const of = (blocks: Block[]): string[] => blocks.flatMap((b) => (b.t === 'media' ? b.ids : b.t === 'list' ? b.items.flatMap(of) : []))
  const ofPart = (p: Part) => [...of(p.before), ...p.steps.flatMap((s) => of(s.blocks)), ...of(p.after)]
  return [...new Set([...(g.cover ? [g.cover] : []), ...of(g.intro), ...g.needs.flatMap(ofPart), ...g.parts.flatMap(ofPart)])]
}
/** The files it was taken from, as "Quelle" names them. */
export const sourcesInGuide = (g: Guide): MentionSign[] => mentionsIn(g.source ?? '')

// ---------------------------------------------------------------- how long something takes

/** "10 bis 15 Minuten" lasts `seconds` to `most`. */
export type Duration = { from: number; to: number; seconds: number; most?: number }
const HOUR = String.raw`(?:stunden?|std\.?|hours?|hrs?\.?|h)`, MIN = String.raw`(?:minuten?|min\.?|minutes?|mins?\.?)`, SEC = String.raw`(?:sekunden?|sek\.?|seconds?|secs?\.?)`
const N = String.raw`(?:\d+[\s\u202f]?[½¼¾]|\d+(?:[.,]\d+)?|[½¼¾]|(?:eine?[rn]?|an?|one)(?=\s)|(?:zwei|drei|vier|fünf|zehn|two|three|four|five|ten)(?=\s)|anderthalb|eineinhalb)`
const DURATION = new RegExp(
  String.raw`(?<![\p{L}\p{N}:.,/])(?:(?<clock>\d{1,2}:[0-5]\d)\s*(?:stunden?|std\.?|hours?)|(?<half>(?:eine\s+|ein\s+)?(?:halbe[nr]?\s+stunde|dreiviertelstunde|viertelstunde)|half\s+an?\s+hour|(?:a\s+)?quarter\s+of\s+an\s+hour)|(?<a>${N})(?:\s*(?:-|–|—|bis(?:\s+zu)?|to|oder|or)\s*(?<b>${N}))?[\s\u202f-]*(?:(?<h>${HOUR})(?:\s*(?:und|and|,)?\s*(?<hm>${N})\s*${MIN})?|(?<m>${MIN})(?:\s*(?:und|and|,)?\s*(?<ms>${N})\s*${SEC})?|(?<s>${SEC})))(?![\p{L}\p{N}])`,
  'giu',
)
const WORDS: Record<string, number> = { zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, five: 5, zehn: 10, ten: 10, anderthalb: 1.5, eineinhalb: 1.5, '½': 0.5, '¼': 0.25, '¾': 0.75 }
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
    else if (half) seconds = (/dreiviertel/.test(half) ? 45 : /viertel|quarter/.test(half) ? 15 : 30) * 60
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
const TOTAL = /gesamt|insgesamt|^(?:zeit|dauer|time)$|total/i
/** How long all of it takes, in seconds: as it says itself, else what its details say together. */
export function guideTime(g: Guide): number | undefined {
  const times = g.details.flatMap((d) => {
    const [t] = durationsIn(d.value)
    return t ? [{ all: TOTAL.test(d.label), seconds: t.most ?? t.seconds }] : []
  })
  return times.find((t) => t.all)?.seconds ?? (times.reduce((n, t) => n + t.seconds, 0) || undefined)
}
