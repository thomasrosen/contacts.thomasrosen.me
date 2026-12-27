import { type ReactNode, useMemo } from 'react'
import { markdownParts, type MarkdownPart } from '@/model/markdown'
import { MARK, mentionsIn, type MentionSign } from '@/model/writtenText'
import { Mention } from './Mention'

/** While bold and italic are looked for, a letter nobody writes stands for each mention. */
const FIRST = 0xe100, HELD = /([\uE100-\uF8FF])/

const render = (parts: MarkdownPart[], mentions: MentionSign[]): ReactNode[] =>
  parts.map((p, i) => {
    if (typeof p === 'string')
      return p.split(HELD).map((s, j) => {
        const m = HELD.test(s) && mentions[s.charCodeAt(0) - FIRST]
        return m ? <Mention key={`${i} ${j}`} ids={m.ids} words={m.words} /> : s
      })
    if (p.tag === 'strong')
      return (
        <strong key={i} className="font-semibold">
          {render(p.parts, mentions)}
        </strong>
      )
    // in a text that is italic anyway (comments), it stands out upright
    return (
      <em key={i} className="in-[.italic]:not-italic">
        {render(p.parts, mentions)}
      </em>
    )
  })

/**
 * A note or comment where it is only shown: bold and italic as in `NoteEditor`, without the
 * markers; whoever is mentioned can be opened. Goes into the element that has the text's style (`whitespace-pre-wrap` for line breaks).
 */
export function Markdown({ text }: { text: string }) {
  return useMemo(() => {
    const plain = text.replace(MARK, ''), mentions = mentionsIn(plain).slice(0, 5000)
    let held = '', at = 0
    mentions.forEach((m, i) => {
      held += plain.slice(at, m.from) + String.fromCharCode(FIRST + i)
      at = m.to
    })
    return render(markdownParts(held + plain.slice(at)), mentions)
  }, [text])
}
