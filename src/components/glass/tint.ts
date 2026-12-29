import type { CSSProperties } from 'react'

/** The colours of the app, by name. Any other is given as #hex or rgb(). */
export const TINTS = { white: '#ffffff', red: '#ff2d3a', orange: '#ff8a1f', yellow: '#ffd21f', green: '#1fbf4b', blue: '#0a7aff', purple: '#a23bf0' }
export type GlassTint = keyof typeof TINTS | `#${string}` | `rgb(${string})`

type Rgb = [number, number, number]
const LUMA: Rgb = [0.213, 0.715, 0.072]
const luma = (c: Rgb) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2]

/** Every channel from 0 to 1. What cannot be read is white. */
export function readColour(tint: GlassTint): Rgb {
  const text = (TINTS as Record<string, string>)[tint] ?? tint
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(text.trim())?.[1]
  if (hex) return [0, 1, 2].map((i) => parseInt(hex.length === 3 ? hex[i] + hex[i] : hex.slice(i * 2, i * 2 + 2), 16) / 255) as Rgb
  const parts = /^rgba?\(([^)]*)\)$/i.exec(text.trim())?.[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3)
  if (parts?.length !== 3) return [1, 1, 1]
  const all = parts.map((n) => Math.min(1, Math.max(0, n.endsWith('%') ? parseFloat(n) / 100 : parseFloat(n) / 255)))
  return all.some(Number.isNaN) ? [1, 1, 1] : (all as Rgb)
}

/** What sepia(1) makes of white. */
const SEPIA: Rgb = [1.351, 1.203, 0.937]
/** The part of hue-rotate() that goes with the sine of the angle. */
const SINE = [[-0.213, -0.715, 0.928], [0.143, 0.14, -0.283], [-0.787, 0.715, 0.072]]

/**
 * The filters that turn any grey into the same colour, lighter or darker: grey x colour, like a layer with
 * "multiply" over it. Without a real blend mode, because Safari does not do that reliably together with
 * backdrop-filter (WebKit 176830). sepia() gives the grey a colour to start with, hue-rotate() and saturate()
 * move it to the one that is wanted: both leave the brightness alone and only turn and stretch, so two
 * equations give the angle and the amount.
 * `most`: the brightest grey that comes in. No step in between gets brighter than 1, where Chrome cuts off and Safari doesn't.
 */
export function colouring(colour: Rgb, most: number) {
  const base = luma(SEPIA), light = Math.max(luma(colour), 0.02)
  const from = SEPIA.map((v) => v / base - 1), to = colour.map((v) => v / light - 1)
  const turned = SINE.map((row) => row[0] * from[0] + row[1] * from[1] + row[2] * from[2])
  // to = x * from + y * turned; red and blue are enough, green follows from the brightness
  const det = from[0] * turned[2] - from[2] * turned[0]
  const x = (to[0] * turned[2] - to[2] * turned[0]) / det, y = (from[0] * to[2] - from[2] * to[0]) / det
  const dim = Math.min(1, 1 / (most * base * Math.max(1.25, ...to.map((v) => v + 1))))
  const n = (v: number) => Number(v.toFixed(4))
  return { dim: n(dim), turn: n((Math.atan2(y, x) * 180) / Math.PI), strength: n(Math.hypot(x, y)), light: n(light / (base * dim)) }
}

/** Light colours carry black words. */
const isLight = (c: Rgb) => luma(c.map((v) => v ** 2.2) as Rgb) > 0.5

/** The colour as the variables that the glass reads (.glass-blur[data-tinted] in index.css). `full`: over black it stays as strong as over white. */
export function tintStyle(tint: GlassTint, full?: boolean): CSSProperties {
  const colour = readColour(tint), light = isLight(colour)
  // how light the colour gets over black and over white
  const [dark, bright] = full ? [0.94, 0.99] : light ? [0.72, 0.97] : [0.38, 1.05]
  const low = 0.5 - (0.5 * (bright - dark)) / (bright + dark), { dim, turn, strength, light: up } = colouring(colour, 1 - low)
  return {
    '--tint': `rgb(${colour.map((v) => Math.round(v * 255)).join(' ')})`,
    '--tint-ink': light ? '#000' : '#fff',
    '--tint-range': (1 - 2 * low).toFixed(4),
    '--tint-colour': `brightness(${dim}) sepia(1) hue-rotate(${turn}deg) saturate(${strength}) brightness(${(up * (bright + dark)).toFixed(4)})`,
  } as CSSProperties
}
