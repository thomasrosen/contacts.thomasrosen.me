/*
 * The colours a picture is made of, and what they are called. Only arithmetic: shared by the app, the
 * server and the tests.
 *
 * How alike two colours are is measured in OKLab, where the same distance looks the same everywhere.
 */

/** `share`: how much of the picture it is, 0 to 1. The most frequent comes first. */
export type PhotoColor = { hex: string; share: number }

export const MOST_COLORS = 5
/** Closer than this it is the same colour in another light. */
const SAME = 0.09
/** Less of the picture than this says nothing about it. */
const LITTLE = 0.03
/** After the third one, a colour that falls off this much against the one before it is left out, with all after it. */
const DROP = 3

type Lab = [l: number, a: number, b: number]
const linear = Float64Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
function labOf(rgb: number): Lab {
  const r = linear[(rgb >> 16) & 255], g = linear[(rgb >> 8) & 255], b = linear[rgb & 255]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s]
}
const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const hexOf = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`
const numberOf = (hex: string) => parseInt(hex.slice(1), 16)

/** The colours of a picture given as RGBA pixels, at most five; see-through parts don't count. */
export function mainColors(px: ArrayLike<number>): PhotoColor[] {
  const exact = new Map<number, number>()
  let all = 0
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    const rgb = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]
    exact.set(rgb, (exact.get(rgb) ?? 0) + 1)
    all++
  }
  if (!all) return []
  // much alike together first: a photo has nearly as many colours as pixels
  const boxes = new Map<number, { n: number; rgb: number; most: number }>()
  for (const [rgb, n] of exact) {
    const key = rgb & 0xf8f8f8, box = boxes.get(key)
    if (!box) boxes.set(key, { n, rgb, most: n })
    else {
      box.n += n
      if (n > box.most) Object.assign(box, { rgb, most: n })
    }
  }
  // around the most frequent ones, everything that looks the same
  const groups: { lab: Lab; n: number; rgb: number; most: number }[] = []
  for (const { n, rgb, most } of [...boxes.values()].sort((a, b) => b.n - a.n)) {
    const lab = labOf(rgb)
    let near: (typeof groups)[number] | undefined, off = SAME
    for (const g of groups) {
      const d = apart(g.lab, lab)
      if (d < off) (off = d), (near = g)
    }
    if (near) near.n += n
    else groups.push({ lab, n, rgb, most })
  }
  const found = groups.map((g) => ({ hex: hexOf(g.rgb), share: Math.round((g.n / all) * 1000) / 1000 })).sort((a, b) => b.share - a.share)
  const end = found.findIndex((c, i) => i === MOST_COLORS || (i > 0 && c.share < LITTLE) || (i > 2 && c.share * DROP < found[i - 1].share))
  return found.slice(0, end < 0 ? MOST_COLORS : end)
}

// ---------------------------------------------------------------- names

export const COLOR_NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'black', 'white', 'grey'] as const
export type ColorName = (typeof COLOR_NAMES)[number]

/** What one would call a colour with the fewest words there are. */
export function colorName(hex: string): ColorName {
  const [l, a, b] = labOf(numberOf(hex)), c = Math.hypot(a, b), h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  if (l < 0.2 || (l < 0.3 && c < 0.04)) return 'black'
  if (l > 0.92 && c < 0.045) return 'white'
  if (c < 0.03) return 'grey'
  if (h < 15 || h >= 345) return l > 0.6 ? 'pink' : 'red'
  if (h < 40) return l > 0.72 && c < 0.16 ? 'pink' : c < 0.1 ? 'brown' : 'red'
  if (h < 75) return l > 0.62 && c > 0.11 ? 'orange' : 'brown'
  if (h < 115) return c > 0.09 && l > 0.68 ? 'yellow' : h < 100 ? 'brown' : 'green'
  if (h < 192) return 'green'
  if (h < 285) return 'blue'
  return h < 325 || l < 0.65 ? 'purple' : 'pink'
}

/** So much of a picture has to have a colour for that to be one of its labels. */
const TELLING = 0.1
export function colorNames(colors: PhotoColor[]): ColorName[] {
  const sum = new Map<ColorName, number>()
  for (const { hex, share } of colors) sum.set(colorName(hex), (sum.get(colorName(hex)) ?? 0) + share)
  return [...sum].filter(([, share]) => share >= TELLING).map(([name]) => name)
}

// ---------------------------------------------------------------- searching

/** So close one hardly sees that it is another colour. */
const CLOSE = 0.045
/** "#fc0", "FFCC00" → "#ffcc00". Three letters alone may well be a word ("bad"): they need the # in front. */
export function parseColor(typed: string): string | undefined {
  const [, hash, hex] = /^(#?)([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typed.trim()) ?? []
  if (!hex || (!hash && hex.length === 3 && !/\d/.test(hex) && new Set(hex.toLowerCase()).size > 1)) return undefined
  return `#${(hex.length === 3 ? [...hex].map((x) => x + x).join('') : hex).toLowerCase()}`
}
/** Whether one of these is that colour, or as good as. */
export function hasColor(colors: PhotoColor[] | undefined, hex: string): boolean {
  if (!colors?.length) return false
  const want = labOf(numberOf(hex))
  return colors.some((c) => c.hex === hex || apart(labOf(numberOf(c.hex)), want) < CLOSE)
}
