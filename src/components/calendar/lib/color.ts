import type { CSSProperties } from 'react'

/** Passes a calendar's colour on to everything inside. */
export const calColor = (color: string) => ({ '--cal': color }) as CSSProperties

/** The colour in its strengths; each works on light and dark ground. */
export const cal = {
  /** quiet ground of an event */
  tint: 'bg-[color-mix(in_oklab,var(--cal)_17%,var(--card))] dark:bg-[color-mix(in_oklab,var(--cal)_30%,var(--card))]',
  tintHover: 'hover:bg-[color-mix(in_oklab,var(--cal)_26%,var(--card))] dark:hover:bg-[color-mix(in_oklab,var(--cal)_40%,var(--card))]',
  /** text on that ground */
  ink: 'text-[color-mix(in_oklab,var(--cal)_58%,black)] dark:text-[color-mix(in_oklab,var(--cal)_45%,white)]',
  /** the full colour: the edge of an event, dots, bars */
  solid: 'bg-(--cal)',
  /** an all-day event */
  strong: 'bg-[color-mix(in_oklab,var(--cal)_34%,var(--card))] dark:bg-[color-mix(in_oklab,var(--cal)_50%,var(--card))]',
}
