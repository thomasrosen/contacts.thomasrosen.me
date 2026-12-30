import { mentionText } from '@/model/writtenText'

const BLOCK = /^(P|DIV|ARTICLE|SECTION|HEADER|UL|OL|LI|H[1-6]|BLOCKQUOTE|TABLE|TR|PRE|DL|DT|DD)$/
const around = (sign: string, text: string) => text.replace(/^(\s*)([^]*?)(\s*)$/, (_, a: string, words: string, b: string) => (words ? `${a}${sign}${words}${sign}${b}` : text))

/** A piece of the page as Markdown, as the app writes it itself: whoever is mentioned as @{ID|words}. */
export function markdownOf(node: Node): string {
  const inside = () => [...node.childNodes].reduce((out, child) => {
    const text = markdownOf(child), block = child instanceof Element && BLOCK.test(child.tagName)
    return out + (out && !out.endsWith('\n') && (block || (child.previousSibling instanceof Element && BLOCK.test(child.previousSibling.tagName))) ? '\n' : '') + text
  }, '')
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? ''
  if (!(node instanceof HTMLElement)) return node instanceof DocumentFragment ? inside() : ''
  const { ref, refWords } = node.dataset
  if (ref) return mentionText(ref.split(' '), refWords === undefined ? undefined : (node.textContent ?? ''))
  switch (node.tagName) {
    case 'BR': return '\n'
    case 'STRONG':
    case 'B': return around('**', inside())
    case 'EM':
    case 'I': return around('*', inside())
    case 'A': return node.getAttribute('href') ? `[${inside()}](${(node as HTMLAnchorElement).href})` : inside()
    case 'LI': return `- ${inside().trim()}\n`
    case 'P': return `${inside().trim()}\n\n`
    case 'TD':
    case 'TH': return `| ${inside().trim()} ${node.nextElementSibling ? '' : '|'}`
    case 'TR': return `${inside()}\n`
    case 'BUTTON':
    case 'SVG':
    case 'STYLE': return node.tagName === 'BUTTON' ? inside() : ''
  }
  const head = /^H([1-6])$/.exec(node.tagName)
  return head ? `${'#'.repeat(Number(head[1]))} ${inside().trim()}\n\n` : inside()
}
