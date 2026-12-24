import { Autolink, type MarkdownExtension, parser } from '@lezer/markdown'

/** block syntax that would hide bold/italic in a plain note (indented or fenced code, HTML) */
const UNUSED = ['IndentedCode', 'FencedCode', 'HTMLBlock', 'HTMLTag', 'InlineCode', 'LinkReference']

/**
 * How notes and comments are read, the same where they are written (`NoteEditor`) and shown
 * (`Markdown`). Web addresses are recognised so that a `_` in one is not taken for italics.
 */
export const noteMarkdown: MarkdownExtension = [{ remove: UNUSED }, Autolink]

const noteParser = parser.configure(noteMarkdown)

/** Text, or a bold/italic part with what is in it. */
export type MarkdownPart = string | { tag: 'strong' | 'em'; parts: MarkdownPart[] }

const TAGS: Record<string, 'strong' | 'em'> = { StrongEmphasis: 'strong', Emphasis: 'em' }

/** A note as text with its bold and italic parts, without their markers. All other text stays as typed. */
export function markdownParts(text: string): MarkdownPart[] {
  if (!/[*_]/.test(text)) return [text]
  const root: MarkdownPart[] = []
  const open = [root]
  let at = 0
  const textTo = (to: number) => {
    if (to > at) open.at(-1)!.push(text.slice(at, to))
    at = Math.max(at, to)
  }
  noteParser.parse(text).iterate({
    enter: (n) => {
      const tag = TAGS[n.name]
      if (tag) {
        textTo(n.from)
        const parts: MarkdownPart[] = []
        open.at(-1)!.push({ tag, parts })
        open.push(parts)
      } else if (n.name === 'EmphasisMark') {
        textTo(n.from)
        at = n.to
      }
    },
    leave: (n) => {
      if (!TAGS[n.name]) return
      textTo(n.to)
      open.pop()
    },
  })
  textTo(text.length)
  return root
}
