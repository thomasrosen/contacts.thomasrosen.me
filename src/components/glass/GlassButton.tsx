import { useContext, useRef, type ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { Glass, GlassTrial } from './Glass'
import { useRubber } from './rubber'

/** Everything of glass that can be touched stands on this: round, on its own layer, and pulling it does not scroll. */
const body = 'relative isolate flex shrink-0 touch-none items-center justify-center rounded-full text-(--glass-ink) select-none [-webkit-touch-callout:none]'

/** A button of glass that gives like rubber: with an icon, a word, or both. */
export function GlassButton({ className, children, onPointerDown, ...props }: ComponentProps<'button'>) {
  const ref = useRef<HTMLButtonElement>(null), rubber = useRubber(ref, useContext(GlassTrial).still)
  return (
    <button ref={ref} type="button" data-slot="glass-button" className={cn(body, 'size-11', className)} {...props} onPointerDown={(e) => (onPointerDown?.(e), rubber.onPointerDown?.(e))}>
      <Glass />
      {children}
    </button>
  )
}

/** Several things on one piece of glass, a bar or a group of buttons; it gives as a whole. */
export function GlassGroup({ className, children, onPointerDown, ...props }: ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null), rubber = useRubber(ref, useContext(GlassTrial).still)
  return (
    <div ref={ref} data-slot="glass-group" className={cn(body, className)} {...props} onPointerDown={(e) => (onPointerDown?.(e), rubber.onPointerDown?.(e))}>
      <Glass />
      {children}
    </div>
  )
}
