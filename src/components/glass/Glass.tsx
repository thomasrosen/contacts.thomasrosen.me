import { createContext, useContext, useId, useRef, type ComponentType, type CSSProperties } from 'react'
import { useLens } from './lens'

export type GlassKind = 'clear' | 'dense'
/** Draws something else in place of the glass, and `still`: without rubber. Only for the page that compares (src/showcase/glass). */
export const GlassTrial = createContext<{ surface?: ComponentType<{ kind: GlassKind }>; still?: boolean }>({})

/**
 * Glass, as the ground of anything: put it into an element that is `relative isolate` and rounded.
 * What is behind that element shines through, blurred a little, darker in the dark and lighter in the
 * light, so that text on it can always be read (.glass in index.css). `clear` for buttons and bars,
 * `dense` for menus and windows, which hold more text. No element around it may have opacity, filter,
 * mask or clip-path: browsers then no longer let anything shine through.
 */
export function Glass({ kind = 'clear' }: { kind?: GlassKind }) {
  const { surface: Other } = useContext(GlassTrial)
  return Other ? <Other kind={kind} /> : <Pane kind={kind} />
}

function Pane({ kind }: { kind: GlassKind }) {
  const ref = useRef<HTMLSpanElement>(null), id = useId().replace(/[^\w-]/g, ''), lens = useLens(ref)
  return (
    <>
      {lens && (
        <svg aria-hidden className="absolute size-0">
          <filter id={id} filterUnits="userSpaceOnUse" x="0" y="0" width={lens.width} height={lens.height} colorInterpolationFilters="sRGB">
            <feImage href={lens.map} x="0" y="0" width={lens.width} height={lens.height} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={lens.scale} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      <span ref={ref} aria-hidden data-slot="glass" data-kind={kind} className="glass" style={lens && ({ '--lens': `url(#${id})` } as CSSProperties)} />
      <span aria-hidden className="glass-light" />
    </>
  )
}
