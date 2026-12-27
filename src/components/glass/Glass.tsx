/** `clear` for buttons and bars, `dense` for menus and windows, which hold more text. */
export type GlassKind = 'clear' | 'dense'

/**
 * Glass, as the ground of anything: put it into an element that is `relative isolate`, and give that
 * element its rounding as --glass-round. Works alike in all browsers (.glass-… in index.css): a blur that
 * is itself a little transparent, so edges behind it stay visible, a shade so that text can be read, a
 * soft glow inside the rim and a line on it, both lit by the colours next to them. All its values are variables there. No
 * element around it may have opacity, filter, mask or clip-path: nothing would shine through any more.
 */
export const Glass = ({ kind = 'clear' }: { kind?: GlassKind }) => (
  <>
    <span aria-hidden data-kind={kind} className="glass glass-blur" />
    <span aria-hidden data-kind={kind} className="glass glass-shade" />
    <span aria-hidden className="glass glass-glow"><span /></span>
    <span aria-hidden className="glass glass-line" />
    <span aria-hidden className="glass glass-touch" />
  </>
)
