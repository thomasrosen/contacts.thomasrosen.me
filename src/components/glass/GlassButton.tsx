import type { ComponentProps, ElementType } from 'react'
import { cn } from '@/lib/utils'
import { Glass } from './Glass'
import { squeeze } from './rubber'
import { tintStyle, type GlassTint } from './tint'

/** Everything of glass that can be touched stands on this: round, on its own layer, and pulling it does not scroll. Alike in light and dark (.glass-float in index.css). */
export const glassBody = 'glass-float relative isolate flex shrink-0 items-center rounded-full select-none [-webkit-touch-callout:none]'

/**
 * The button of every bar and of everything that floats, of glass that gives like rubber: with an icon, a word, or both.
 * Opens a menu too: `<DropdownMenuTrigger render={<GlassButton />}>`. `tint`: its colour, by name or any
 * #hex or rgb(); what is behind it still shows, in that colour. `on`: what it stands for is
 * switched on, or it is the one to press (white). `flat`: on something that is of glass already, or in a page.
 */
export function GlassButton({ className, children, on, tint = on ? 'white' : undefined, flat, style, onPointerDown, ...props }: ComponentProps<'button'> & { on?: boolean; tint?: GlassTint; flat?: boolean }) {
  return (
    <button type="button" data-slot="glass-button" data-tint={tint} style={tint ? { ...tintStyle(tint), ...style } : style} className={cn(glassBody, 'touch-none justify-center', className)} {...props} onPointerDown={(e) => (onPointerDown?.(e), squeeze(e))}>
      <Glass kind={flat ? 'flat' : 'clear'} tinted={!!tint} />
      {children}
    </button>
  )
}

/** Several things on one piece of glass: a bar, a group of buttons, a field (`as="label"`), a link (`as="a"`). It gives as a whole; `still`: not at all, where something in it is pulled. `tint` as for a button, but strong over black too. */
export function GlassGroup({ as: Box = 'div', className, children, still, flat, tint, style, onPointerDown, ...props }: ComponentProps<'div'> & { as?: ElementType; still?: boolean; flat?: boolean; tint?: GlassTint; htmlFor?: string; href?: string; target?: string; rel?: string }) {
  return (
    <Box data-slot="glass-group" data-tint={tint} style={tint ? { ...tintStyle(tint, true), ...style } : style} className={cn(glassBody, !still && 'touch-none', className)} {...props} onPointerDown={(e: React.PointerEvent<HTMLElement>) => (onPointerDown?.(e as React.PointerEvent<HTMLDivElement>), !still && squeeze(e))}>
      <Glass kind={flat ? 'flat' : 'clear'} tinted={!!tint} />
      {children}
    </Box>
  )
}
