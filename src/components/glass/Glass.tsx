import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** `clear` for buttons and bars, `dense` for menus and windows, which hold more text. `flat` for what lies on glass already: no shadow and no light from around, only a stronger blur and a thin rim. */
export type GlassKind = 'clear' | 'dense' | 'flat'
/** What glass can be coloured with (--tint-… in index.css). White and yellow carry black words. */
export type GlassTint = 'white' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'

/**
 * Glass, as the ground of anything: put it into an element that is `relative isolate`, and give that
 * element its rounding as --glass-round. Works alike in all browsers (.glass-… in index.css): a blur that
 * is itself a little transparent, so edges behind it stay visible, and shaded so that text can be read, a
 * soft glow inside the rim and a line on it, both lit by the colours next to them. All its values are variables there. No
 * element around it may have opacity, filter, mask or clip-path: nothing would shine through any more.
 * `tint`: a colour over it; what is behind then only makes it lighter and darker.
 */
export const Glass = ({ kind = 'clear', tint }: { kind?: GlassKind; tint?: GlassTint }) => (
  <>
    <span aria-hidden data-kind={kind} className="glass glass-blur" />
    {kind !== 'flat' && <span aria-hidden className="glass glass-glow"><span /></span>}
    {/* over the glow, or that would be a grey rim around the colour */}
    {tint && <span aria-hidden className="glass glass-tint" />}
    {kind !== 'flat' && <span aria-hidden className="glass glass-line" />}
    <span aria-hidden className="glass glass-touch" />
  </>
)

/** For the box around a GlassPane. It springs out of its button; only the glass and the words fade, never the box: glass inside something half transparent shows nothing. */
export const glassMenu = 'glass-menu isolate rounded-(--glass-round) text-sm text-foreground outline-none'

/** The inside of every menu and small window: dense glass, and what stands on it, which scrolls when there is too much of it. */
export const GlassPane = ({ className, children }: { className?: string; children?: ReactNode }) => (
  <>
    <Glass kind="dense" />
    <div className={cn('glass-words rounded-[inherit]', className)}>{children}</div>
  </>
)
