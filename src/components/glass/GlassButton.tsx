import type { ComponentProps, ElementType } from 'react'
import { cn } from '@/lib/utils'
import { Glass } from './Glass'
import { squeeze } from './rubber'

/** Everything of glass that can be touched stands on this: round, on its own layer, and pulling it does not scroll. Alike in light and dark (.glass-float in index.css). */
export const glassBody = 'glass-float relative isolate flex shrink-0 items-center rounded-full select-none [-webkit-touch-callout:none]'

/**
 * A button that floats above a view, of glass that gives like rubber: with an icon, a word, or both.
 * Opens a menu too: `<DropdownMenuTrigger render={<GlassButton />}>`. `on`: what it stands for is switched on.
 */
export function GlassButton({ className, children, on, onPointerDown, ...props }: ComponentProps<'button'> & { on?: boolean }) {
  return (
    <button type="button" data-slot="glass-button" data-on={on || undefined} className={cn(glassBody, 'touch-none justify-center', className)} {...props} onPointerDown={(e) => (onPointerDown?.(e), squeeze(e))}>
      <Glass />
      {children}
    </button>
  )
}

/** Several things on one piece of glass: a bar, a group of buttons, a field (`as="label"`). It gives as a whole; `still`: not at all, where something in it is pulled. */
export function GlassGroup({ as: Box = 'div', className, children, still, onPointerDown, ...props }: ComponentProps<'div'> & { as?: ElementType; still?: boolean; htmlFor?: string }) {
  return (
    <Box data-slot="glass-group" className={cn(glassBody, !still && 'touch-none', className)} {...props} onPointerDown={(e: React.PointerEvent<HTMLElement>) => (onPointerDown?.(e as React.PointerEvent<HTMLDivElement>), !still && squeeze(e))}>
      <Glass />
      {children}
    </Box>
  )
}
