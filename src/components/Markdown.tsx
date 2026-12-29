import { Fragment, type ReactNode, useMemo } from 'react'
import { addressOf, markdownParts, type MarkdownPart } from '@/model/markdown'
import { MARK, mentionsIn, type MentionSign } from '@/model/writtenText'
import { Mention } from './Mention'

/** While the signs of Markdown are looked for, a letter nobody writes stands for each mention. */
const FIRST = 0xe100, HELD = /([\uE100-\uF8FF])/

const render = (parts: MarkdownPart[], mentions: MentionSign[], words?: (text: string) => ReactNode): ReactNode[] =>
  parts.map((p, i) => {
    if (typeof p === 'string')
      return p.split(HELD).map((s, j) => {
        const m = HELD.test(s) && mentions[s.charCodeAt(0) - FIRST]
        return m ? <Mention key={`${i} ${j}`} ids={m.ids} words={m.words} /> : words ? <Fragment key={`${i} ${j}`}>{words(s)}</Fragment> : s
      })
    if (p.tag === 'strong')
      return (
        <strong key={i} className="font-semibold">
          {render(p.parts, mentions, words)}
        </strong>
      )
    if (p.tag === 'head')
      return (
        <strong key={i} className="font-semibold">
          {render(p.parts, mentions, words)}
        </strong>
      )
    if (p.tag === 'quote')
      return (
        <span key={i} className="block border-l-3 border-foreground/20 pl-2">
          {render(p.parts, mentions, words)}
        </span>
      )
    if (p.tag === 'link') return <Address key={i} href={p.href}>{render(p.parts, mentions, words)}</Address>
    // in a text that is italic anyway (comments), it stands out upright
    return (
      <em key={i} className="in-[.italic]:not-italic">
        {render(p.parts, mentions, words)}
      </em>
    )
  })

/** Not an `<a>`: it may stand inside a button. */
function Address({ href, children }: { href: string; children: ReactNode }) {
  const to = addressOf(href)
  const open = (e: React.SyntheticEvent) => to && (e.stopPropagation(), e.preventDefault(), window.open(to, '_blank', 'noopener'))
  if (!to) return children
  return (
    <span role="link" tabIndex={0} title={href} className="text-link cursor-pointer" onClick={open} onKeyDown={(e) => e.key === 'Enter' && open(e)}>
      {children}
    </span>
  )
}

/**
 * A note or comment where it is only shown: as in the editor, without the signs of
 * Markdown; whoever is mentioned can be opened. Goes into the element that has the text's style (`whitespace-pre-wrap` for line breaks).
 * `words`: draws the plain words in it, where something in them is more than that.
 */
export function Markdown({ text, words }: { text: string; words?: (text: string) => ReactNode }) {
  return useMemo(() => {
    const plain = text.replace(MARK, ''), mentions = mentionsIn(plain).slice(0, 5000)
    let held = '', at = 0
    mentions.forEach((m, i) => {
      held += plain.slice(at, m.from) + String.fromCharCode(FIRST + i)
      at = m.to
    })
    return render(markdownParts(held + plain.slice(at)), mentions, words)
  }, [text, words])
}
