import { readMark } from '@/model/mark'
import { shadesOf } from '@/model/sign'
import { symbolPath } from './symbols'

/* What a category is shown with (model/mark.ts), for everything that is no React: map, graph, words in a text. */

const SVG = 'http://www.w3.org/2000/svg'
/** A colour alone is a dot this large, compared to a symbol. */
const DOT = 0.66

/** As an element as high as its text. `ink`: the colour of a symbol that has none. */
export function markElement(mark: string, ink = '#3a3a3c'): HTMLElement | SVGElement {
  const { icon, color, emoji } = readMark(mark)
  const path = icon && symbolPath(icon)
  if (path) {
    const svg = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path')
    svg.setAttribute('viewBox', '0 -960 960 960')
    svg.setAttribute('aria-hidden', 'true')
    svg.style.cssText = `width:1.2em;height:1.2em;fill:${color || ink}`
    p.setAttribute('d', path)
    svg.appendChild(p)
    return svg
  }
  const el = document.createElement('span')
  if (color) el.style.cssText = `width:${DOT}em;height:${DOT}em;border-radius:50%;background:${color};box-shadow:inset 0 0 0 1px rgb(0 0 0 / 0.12)`
  else el.textContent = emoji
  return el
}

const paths = new Map<string, Path2D>()
/** The drawing of a symbol (`d`, in a box of 960 above the line) as large as `size`, with its middle at x, y, in the colour that is set. */
export function drawPath(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, d: string, x: number, y: number, size: number) {
  let path = paths.get(d)
  if (!path) paths.set(d, (path = new Path2D(d)))
  c.save()
  c.translate(x, y)
  c.scale(size / 960, size / 960)
  c.translate(-480, 480)
  c.fill(path)
  c.restore()
}
/** Into a canvas, with its middle at x, y. */
export function drawMark(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, mark: string, x: number, y: number, size: number, ink: string, font: string) {
  const { icon, color, emoji } = readMark(mark)
  const d = icon && symbolPath(icon)
  c.save()
  if (d) {
    c.fillStyle = color || ink
    drawPath(c, d, x, y, size * 1.2)
  } else if (color) {
    c.beginPath()
    c.arc(x, y, (size * DOT) / 2, 0, Math.PI * 2)
    c.fillStyle = color
    c.fill()
    c.strokeStyle = 'rgba(0,0,0,.12)'
    c.lineWidth = size * 0.04
    c.stroke()
  } else {
    c.font = `${size}px ${font}`
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    // by its real size: emojis sit differently in every font
    const m = c.measureText(emoji)
    c.fillText(emoji, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  }
  c.restore()
}

const places = new Map<string, string>()
/** The round sign of a place (model/sign.ts) as a picture for a style sheet, so small that only its symbol is on it: a pin where it has none. */
export function placeUrl(mark: string, dark: boolean) {
  const key = `${mark}|${dark}`, known = places.get(key)
  if (known) return known
  const { icon, emoji } = readMark(mark), { top, bottom, ink } = shadesOf(mark, dark)
  const inside = emoji ? `<text x='50' y='52' text-anchor='middle' dominant-baseline='central' font-size='56'>${emoji}</text>` : `<svg x='15' y='15' width='70' height='70' viewBox='0 -960 960 960'><path fill='${ink}' d='${(icon && symbolPath(icon)) || symbolPath('location_on')}'/></svg>`
  const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><linearGradient id='g' x2='0' y2='1'><stop stop-color='${top}'/><stop offset='1' stop-color='${bottom}'/></linearGradient><circle cx='50' cy='50' r='50' fill='url(#g)'/>${inside}</svg>`)}")`
  places.set(key, url)
  return url
}

/** As a picture for a style sheet; '' where it is an emoji, which is text. */
export function markUrl(mark: string, ink: string) {
  const { icon, color } = readMark(mark), path = icon && symbolPath(icon)
  if (!path && !color) return ''
  const inside = path ? `<path fill='${color || ink}' d='${path}'/>` : `<circle cx='480' cy='-480' r='300' fill='${color}'/>`
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-180 -1140 1320 1320'>${inside}</svg>`)}")`
}
