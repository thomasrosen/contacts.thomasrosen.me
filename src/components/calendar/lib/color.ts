import type { CSSProperties } from 'react'

/** Black or white, whichever reads better on this colour. */
function textOn(color: string) {
  const n = parseInt(color.slice(1), 16)
  if (color.length !== 7 || Number.isNaN(n)) return 'white'
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : 'white'
}

/** Passes a calendar's colour on to everything inside, with the colour for text on it. */
export const calColor = (color: string) => ({ '--cal': color, '--cal-on': textOn(color) }) as CSSProperties

/** The colour in its strengths; each works on light and dark ground. */
export const cal = {
  /** quiet ground of an event */
  tint: 'bg-[color-mix(in_oklab,var(--cal)_20%,var(--card))] dark:bg-[color-mix(in_oklab,var(--cal)_34%,var(--card))]',
  tintHover: 'hover:bg-[color-mix(in_oklab,var(--cal)_30%,var(--card))] dark:hover:bg-[color-mix(in_oklab,var(--cal)_44%,var(--card))]',
  /** text on that ground */
  ink: 'text-[color-mix(in_oklab,var(--cal)_62%,black)] dark:text-[color-mix(in_oklab,var(--cal)_42%,white)]',
  /** the full colour: the edge of an event, dots, bars */
  solid: 'bg-(--cal)',
  /** open: the full colour with its text */
  full: 'bg-(--cal) text-(--cal-on)',
}
