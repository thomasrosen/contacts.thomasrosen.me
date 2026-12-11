/**
 * Suggested category colours for a white background: every hue comes as a pair –
 * a vivid ("hervorgehoben") and a muted ("normal") variant of the same hue.
 * Based on Apple's system colours, tuned for contrast on white.
 */
export const COLOR_PAIRS: { name: string; vivid: string; muted: string }[] = [
  { name: 'Rot', vivid: '#FF2D2D', muted: '#B5605B' },
  { name: 'Orange', vivid: '#FF8A00', muted: '#B8834A' },
  { name: 'Gelb', vivid: '#F2B700', muted: '#A8914A' },
  { name: 'Grün', vivid: '#00C853', muted: '#5E9C6B' },
  { name: 'Mint', vivid: '#00BFA5', muted: '#4F9A93' },
  { name: 'Cyan', vivid: '#00A9FF', muted: '#5A8FAD' },
  { name: 'Blau', vivid: '#2962FF', muted: '#5577A8' },
  { name: 'Indigo', vivid: '#5B4BFF', muted: '#6A68A3' },
  { name: 'Lila', vivid: '#C724F2', muted: '#8E6BA5' },
  { name: 'Pink', vivid: '#FF1F7A', muted: '#A85A72' },
  { name: 'Braun', vivid: '#B9772E', muted: '#8C7A65' },
  { name: 'Grau', vivid: '#52525B', muted: '#A1A1AA' },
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
