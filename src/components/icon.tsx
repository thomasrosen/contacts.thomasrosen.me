import type { ComponentType, SVGProps } from 'react'

export type IconProps = SVGProps<SVGSVGElement> & {
  /** the filled drawing, where there is one: something is on, or stands for itself */
  filled?: boolean
  /** thicker, for very small ones and those in a coloured circle */
  bold?: boolean
}
export type IconType = ComponentType<IconProps> & { /** its name at fonts.google.com/icons */ symbol?: string; /** what is drawn, in a box of 960 above the line */ path?: string; canFill?: boolean }

const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)?.[1] ?? ''

/** Makes a component of the file of a Material Symbol. `turn`: how it is mirrored. */
export function icon(symbol: string, svg: string, svgFilled?: string, turn?: string): IconType {
  const line = pathOf(svg), full = svgFilled ? pathOf(svgFilled) : line
  const Icon: IconType = ({ filled, bold, ...props }) => (
    <svg viewBox="0 -960 960 960" width={24} height={24} fill="currentColor" stroke={bold ? 'currentColor' : undefined} strokeWidth={bold ? 45 : undefined} aria-hidden={props['aria-label'] ? undefined : true} data-icon-name={symbol} {...props}>
      <path d={filled ? full : line} transform={turn && `translate(0 -960) ${turn}`} />
    </svg>
  )
  Icon.symbol = symbol
  Icon.path = line
  Icon.canFill = !!svgFilled
  return Icon
}
