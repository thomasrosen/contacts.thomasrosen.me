import { tr } from '../i18n'
/**
 * Suggested category colours for a white background: every hue comes as a pair –
 * a vivid ("hervorgehoben") and a muted ("normal") variant of the same hue.
 * Based on Apple's system colours, tuned for contrast on white.
 */
export const COLOR_PAIRS: { name: string; vivid: string; muted: string }[] = [
  { name: tr('color.red'), vivid: '#FF2D2D', muted: '#B5605B' },
  { name: tr('color.orange'), vivid: '#FF8A00', muted: '#B8834A' },
  { name: tr('color.yellow'), vivid: '#F2B700', muted: '#A8914A' },
  { name: tr('color.green'), vivid: '#00C853', muted: '#5E9C6B' },
  { name: tr('color.mint'), vivid: '#00BFA5', muted: '#4F9A93' },
  { name: tr('color.cyan'), vivid: '#00A9FF', muted: '#5A8FAD' },
  { name: tr('color.blue'), vivid: '#2962FF', muted: '#5577A8' },
  { name: tr('color.indigo'), vivid: '#5B4BFF', muted: '#6A68A3' },
  { name: tr('color.purple'), vivid: '#C724F2', muted: '#8E6BA5' },
  { name: tr('color.pink'), vivid: '#FF1F7A', muted: '#A85A72' },
  { name: tr('color.brown'), vivid: '#B9772E', muted: '#8C7A65' },
  { name: tr('color.grey'), vivid: '#52525B', muted: '#A1A1AA' },
]

const rgb = (hex: string) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
/** relative luminance 0..1 */
export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** black or white text, whichever reads better on this colour */
export const textOn = (hex: string) => (luminance(hex) > 0.4 ? '#111111' : '#ffffff')
export const isNearWhite = (hex: string) => luminance(hex) > 0.82

// ---------------------------------------------------------------- automatic muted variant

const toHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
/** So much of `b` (0 to 1) mixed into `a`. */
export function mix(a: string, b: string, part: number) {
  const x = rgb(a), y = rgb(b)
  return toHex(x[0] + (y[0] - x[0]) * part, x[1] + (y[1] - x[1]) * part, x[2] + (y[2] - x[2]) * part)
}

function hsl(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function fromHsl(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h * 12) % 12
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255
  }
  return toHex(f(0), f(8), f(4))
}

/**
 * The quiet version of a category colour: same hue, much less saturated and dark – essentially a
 * dark grey with a faint tint. All muted colours look alike at first glance but stand apart
 * clearly from the vivid ones.
 */
export function mutedOf(hex: string) {
  const [h, s] = hsl(hex)
  const sat = s * 0.22
  // pick the lightness that gives luminance ≈ 0.07 (a dark grey)
  let lo = 0, hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (luminance(fromHsl(h, sat, mid)) < 0.07) lo = mid
    else hi = mid
  }
  return fromHsl(h, sat, (lo + hi) / 2)
}

// ---------------------------------------------------------------- people (presence, cursors)

/**
 * Colours for people (cursors, presence). Clearly different from each other, all dark enough for
 * white text (contrast ≥ 4.5:1) and visible on white and dark backgrounds.
 */
const PERSON_COLORS = ['#D92D20', '#C2410C', '#A15C07', '#4D7C0F', '#15803D', '#0F766E', '#0E7490', '#1D4ED8', '#4338CA', '#6D28D9', '#A21CAF', '#BE185D', '#9F1239', '#475569']

/** A person's colour, derived from their id: everyone sees the same colour for them, nobody picks it. */
export function personColor(id: string) {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return PERSON_COLORS[(h >>> 0) % PERSON_COLORS.length]
}
/** the person colour as a translucent highlight (selections of others) */
export const personColorLight = (id: string) => personColor(id) + '33'
