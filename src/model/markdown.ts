import { Autolink, type MarkdownExtension, parser } from '@lezer/markdown'
import { MARK, mentionsIn, withoutMarks } from './writtenText'

/** block syntax that would hide bold/italic in a plain note (indented or fenced code, HTML) */
const UNUSED = ['IndentedCode', 'FencedCode', 'HTMLBlock', 'HTMLTag', 'InlineCode', 'LinkReference']

/**
 * How notes and comments are read, the same where they are written (`NoteEditor`) and shown
 * (`Markdown`). Web addresses are recognised so that a `_` in one is not taken for italics.
 */
export const noteMarkdown: MarkdownExtension = [{ remove: UNUSED }, Autolink]

export const noteParser = parser.configure(noteMarkdown)

/** Text, or something in it that looks different, with what is in that. */
export type MarkdownPart = string | { tag: 'strong' | 'em' | 'head' | 'quote'; parts: MarkdownPart[] } | { tag: 'link'; href: string; parts: MarkdownPart[] }

const TAGS: Record<string, 'strong' | 'em'> = { StrongEmphasis: 'strong', Emphasis: 'em' }
type Node = ReturnType<typeof noteParser.parse>['topNode']

/** A note as it is read, without the signs of Markdown. All other text stays as typed. */
export function markdownParts(text: string): MarkdownPart[] {
  if (!/[*_#>+\\[<-]|www\.|:\/\/|@/.test(text)) return [text]
  const inside = (node: Node, from = node.from, to = node.to): MarkdownPart[] => {
    const out: MarkdownPart[] = []
    let at = from
    const space = (n: number) => (text[n] === ' ' ? n + 1 : n)
    /** What stands before it, then `parts`, and it goes on at `next`. */
    const put = (before: number, next: number, ...parts: MarkdownPart[]) => {
      if (before > at) out.push(text.slice(at, before))
      out.push(...parts)
      at = Math.max(at, next)
    }
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.from < from || n.to > to) continue
      const tag = TAGS[n.name], url = n.name === 'URL' ? n : n.getChild('URL'), marks = n.getChildren('LinkMark')
      if (tag) put(n.from, n.to, { tag, parts: inside(n) })
      else if (n.name.startsWith('ATXHeading')) put(n.from, n.to, { tag: 'head', parts: inside(n) })
      // it stands on lines of its own
      else if (n.name === 'Blockquote') put(n.from, text[n.to] === '\n' ? n.to + 1 : n.to, { tag: 'quote', parts: inside(n) })
      else if (n.name === 'EmphasisMark') put(n.from, n.to)
      else if (n.name === 'QuoteMark' || (n.name === 'HeaderMark' && n.from === node.from && space(n.to) > n.to)) put(n.from, space(n.to))
      else if (n.name === 'ListMark' && n.to - n.from === 1) put(n.from, n.to, '•')
      else if (n.name === 'Escape') put(n.from, n.to, text.slice(n.from + 1, n.to))
      else if (url && (n.name === 'URL' || n.name === 'Autolink')) put(n.from, n.to, { tag: 'link', href: text.slice(url.from, url.to), parts: [text.slice(url.from, url.to)] })
      else if (url && (n.name === 'Link' || n.name === 'Image') && marks[1].from > marks[0].to) put(n.from, n.to, { tag: 'link', href: text.slice(url.from, url.to), parts: inside(n, marks[0].to, marks[1].from) })
      else if (n.firstChild) put(n.from, n.to, ...inside(n))
    }
    put(to, to)
    return out
  }
  return inside(noteParser.parse(text).topNode, 0, text.length)
}
const plainText = (parts: MarkdownPart[]): string => parts.map((p) => (typeof p === 'string' ? p : plainText(p.parts) + (p.tag === 'quote' ? '\n' : ''))).join('')
/** Only the words, without any signs. */
export const readable = (text: string) => plainText(markdownParts(withoutMarks(text)))

/** So many letters are looked at for the first lines of a text. */
const SEEN = 1500
/**
 * The first lines of a text for a list, still with its links and bold words: without empty lines and without the signs that only
 * shape a paragraph. `title`: what stands above it already and is not said again.
 */
export function firstLines(text: string, title = ''): string {
  let from = text.slice(0, SEEN)
  // not in the middle of a mention
  const torn = from.length < text.length && mentionsIn(text.slice(0, SEEN + 500)).find((m) => m.from < SEEN && m.to > SEEN)
  if (torn) from = from.slice(0, torn.from)
  const lines = from.replace(MARK, '').split('\n').map((l) => l.replace(/^\s*(?:#{1,6}\s+|(?:>\s?)+)/, '').trim()).filter((l) => l && !/^(?:[-*_=`~]\s*){3,}\w*$/.test(l))
  if (title && lines[0] && readable(lines[0]).trim() === title.trim()) lines.shift()
  return lines.slice(0, 12).join('\n')
}

/** Where a link in a text leads; only what a browser, mail or phone opens. */
export function addressOf(href: string): string | undefined {
  if (/^(https?|mailto|tel):/i.test(href)) return href
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(href)) return undefined
  return href.includes('@') && !href.includes('/') ? `mailto:${href}` : `https://${href}`
}
