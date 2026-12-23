/** The app's font, for measuring and drawing text outside the page. */
export const FONT_FAMILY = "'Geist Variable', sans-serif"

let ctx: CanvasRenderingContext2D | null | undefined
const known = new Map<string, number>()

/** Width of a text in px. */
export function textWidth(text: string, font: string): number {
  const key = font + text
  let w = known.get(key)
  if (w !== undefined) return w
  if (ctx === undefined) ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (!ctx) return text.length * 7
  ctx.font = font
  w = ctx.measureText(text).width
  // the font may still be on its way: measured again then
  if (document.fonts?.check(font)) known.set(key, w)
  return w
}

/** Break a text into lines that are at most `max` wide: between words, after hyphens, and only a word that is too long by itself inside it. */
export function breakLines(text: string, font: string, max: number): string[] {
  const fits = (s: string) => textWidth(s, font) <= max
  const lines: string[] = []
  let line = ''
  for (const part of text.trim().split(/\s+|(?<=\p{L}-)(?=\p{L})/u)) {
    const glue = !line || line.endsWith('-') ? '' : ' '
    if (fits(line + glue + part)) {
      line += glue + part
      continue
    }
    if (line) lines.push(line)
    line = part
    while (!fits(line)) {
      const letters = [...line]
      let n = letters.length - 1
      while (n > 1 && !fits(letters.slice(0, n).join('') + '-')) n--
      lines.push(letters.slice(0, n).join('') + '-')
      line = letters.slice(n).join('')
    }
  }
  if (line || !lines.length) lines.push(line)
  return lines
}
