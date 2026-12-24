import { type ReactNode, useMemo } from 'react'
import { markdownParts, type MarkdownPart } from '@/model/markdown'

const render = (parts: MarkdownPart[]): ReactNode[] =>
  parts.map((p, i) => {
    if (typeof p === 'string') return p
    if (p.tag === 'strong')
      return (
        <strong key={i} className="font-semibold">
          {render(p.parts)}
        </strong>
      )
    // in a text that is italic anyway (comments), it stands out upright
    return (
      <em key={i} className="in-[.italic]:not-italic">
        {render(p.parts)}
      </em>
    )
  })

/**
 * A note or comment where it is only shown: bold and italic as in `NoteEditor`, without the
 * markers. Goes into the element that has the text's style (`whitespace-pre-wrap` for line breaks).
 */
export function Markdown({ text }: { text: string }) {
  return useMemo(() => render(markdownParts(text)), [text])
}
