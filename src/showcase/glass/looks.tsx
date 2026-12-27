import { useId, useLayoutEffect, useRef, type ComponentType, type CSSProperties } from 'react'
import { bends, useLens } from '@/components/glass/lens'
import type { GlassKind } from '@/components/glass/Glass'
import type { Key } from '@/i18n'
import { cn } from '@/lib/utils'

/* What can be compared. Each only draws the ground; what stands on it is the same everywhere. */

const under = 'pointer-events-none absolute inset-0 -z-1 rounded-[inherit]'

/** `floatSurface` (MainViewSwitch) and `menuSurface` (ui/surface) as they are in the app, only that they follow the switch for light and dark here. */
const Today = ({ kind }: { kind: GlassKind }) => (
  <span className={cn(under, kind === 'clear' ? 'bg-float shadow-lg after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-[light-dark(transparent,rgb(255_255_255/0.1))] after:ring-inset' : 'bg-popover shadow-lg ring-1 ring-foreground/10')} />
)

/** `PlaySign` (doc/FileTile): the same grey, blur and rim, for any shape. */
const LikePlay = () => (
  <>
    <span className={cn(under, 'bg-[rgb(140_140_140/0.4)] shadow-[0_0_4px_rgb(0_0_0/0.12)] backdrop-blur-[5px]')} />
    <span className={cn(under, 'bg-[linear-gradient(to_right,rgb(0_0_0/0.13),transparent_0.75rem,transparent_calc(100%-0.75rem),rgb(0_0_0/0.13))]')} />
    <span className={cn(under, 'border border-transparent bg-[linear-gradient(rgb(255_255_255/0.44),rgb(255_255_255/0.24)_14%,transparent_27%,rgb(0_0_0/0.17)_42%,rgb(0_0_0/0.17)_58%,transparent_73%,rgb(255_255_255/0.24)_86%,rgb(255_255_255/0.44))] bg-origin-border [mask:linear-gradient(#000_0_0)_padding-box_exclude,linear-gradient(#000_0_0)]')} />
  </>
)

/**
 * Without an SVG filter, for Safari: several layers that look through at the same place, each limited to
 * a part of the glass. In the middle more blur and more colour, towards the rim it gets clearer and
 * stronger in colour, and the very edge catches the colours around it (page.css).
 */
function Layers({ kind }: { kind: GlassKind }) {
  const ref = useRef<HTMLSpanElement>(null), lens = useLens(ref, true)
  return (
    <span ref={ref} data-kind={kind} className={cn(under, 'glass-layers')} style={lens && ({ '--middle': `url(${lens.middle})` } as CSSProperties)}>
      <i className="rim" />
      {lens && <i className="middle" />}
      <i className="edge" />
      <i className="shine" />
    </span>
  )
}

/**
 * Bends in Safari too, but a copy of the page: every piece of glass has all of it inside once more, moved to
 * where it stands and kept in step with scrolling. Only the bars and buttons; menus would each need one more.
 */
function Copied() {
  const ref = useRef<HTMLSpanElement>(null), id = useId().replace(/[^\w-]/g, ''), lens = useLens(ref, true)
  useLayoutEffect(() => {
    const box = ref.current, page = document.querySelector<HTMLElement>('main')
    if (!box || !page) return
    let copy: HTMLElement | undefined, shelves: [Element, Element][] = [], parts: { el: HTMLElement; top: number; bottom: number }[] = [], left = 0, top = 0
    const follow = () => {
      if (!copy) return
      const y = page.scrollTop
      copy.style.transform = `translate(${-left}px,${-top - y}px)`
      for (const p of parts) p.el.style.visibility = p.bottom < y + top - 50 || p.top > y + top + box.offsetHeight + 50 ? 'hidden' : ''
      for (const [from, to] of shelves) if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft
    }
    const take = () => {
      // where it stands without what the rubber does to it
      const parent = box.parentElement!, moved = parent.style.transform
      parent.style.transform = ''
      ;({ left, top } = box.getBoundingClientRect())
      parent.style.transform = moved
      copy = document.createElement('div')
      copy.style.cssText = `position:absolute;left:0;top:0;width:${page.clientWidth}px`
      copy.append(...[...page.children].map((x) => x.cloneNode(true)))
      box.replaceChildren(copy)
      const all = (el: Element) => [...el.querySelectorAll('.overflow-x-auto')]
      const copies = all(copy)
      shelves = all(page).map((x, i) => [x, copies[i]])
      const real = page.children.length === 1 ? page.children[0] : page, same = page.children.length === 1 ? copy.children[0] : copy
      const base = page.getBoundingClientRect().top - page.scrollTop
      parts = [...real.children].map((x, i) => {
        const r = x.getBoundingClientRect()
        return { el: same.children[i] as HTMLElement, top: r.top - base, bottom: r.bottom - base }
      })
      follow()
    }
    take()
    const changed = new MutationObserver(take), sized = new ResizeObserver(take)
    changed.observe(page, { childList: true })
    sized.observe(page)
    page.addEventListener('scroll', follow, { capture: true, passive: true })
    return () => {
      changed.disconnect()
      sized.disconnect()
      page.removeEventListener('scroll', follow, true)
      box.replaceChildren()
    }
  }, [])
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
      <span className={cn(under, 'overflow-hidden')}>
        <span ref={ref} aria-hidden inert className="absolute inset-0 overflow-hidden rounded-[inherit] bg-background text-foreground" style={{ borderRadius: 'inherit', filter: `blur(var(--glass-clear-blur)) saturate(1.7) brightness(var(--glass-bright))${lens ? ` url(#${id})` : ''}` }} />
      </span>
      <span className="glass glass-over" />
      <span className="glass-light" />
    </>
  )
}
const Copy = ({ kind }: { kind: GlassKind }) => (kind === 'clear' ? <Copied /> : <Layers kind={kind} />)

export type Look = { id: string; name: Key; surface?: ComponentType<{ kind: GlassKind }>; still?: boolean; ink?: string }
export const LOOKS: Look[] = [
  { id: 'today', name: 'showcase.glass-today', surface: Today, still: true },
  { id: 'play', name: 'showcase.glass-play', surface: LikePlay, ink: '#fff' },
  // Safari and Firefox show the same glass, but don't bend
  { id: 'liquid', name: bends ? 'showcase.glass-liquid' : 'showcase.glass-flat' },
  { id: 'layers', name: 'showcase.glass-layers', surface: Layers },
  { id: 'copy', name: 'showcase.glass-copy', surface: Copy },
]
