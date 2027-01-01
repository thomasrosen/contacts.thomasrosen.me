import { cubicBezier } from 'motion/react'
import { Component, createRef, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Side } from '@/state/panes'

/*
 * Desktop: the big view and the small card over it, and how they change places (rules: state/panes.ts). Each
 * stands in a Frame that stays the same element while it is big or small, so a map or a list goes on as it is.
 *
 * Moving: the new arrangement is there at once, then each frame is moved from where it was to where it is now.
 * What is in it is laid out only once, for its new size, and the frame is a window on it that changes its size. What
 * it looked like before lies over it as a copy and fades. What is in the middle stays in the middle, and on a page
 * the one picture grows into the other, and the page with it.
 */

export type Role = 'big' | 'small' | /** there, but something else is over it */ 'under'

/** As wide as a small one is, and the distance to the edges. */
export const CARD = '26rem'
export const CARD_ROOM = `calc(${CARD} + 0.75rem)`

const TIME = 620
const ease = cubicBezier(0.3, 0.75, 0.1, 1)

const place: Record<Role, string> = { big: 'inset-0 z-1', under: 'invisible inset-0 z-0', small: 'top-(--edge-t) bottom-3 z-20 w-[26rem] max-w-[calc(100%-1.5rem)] rounded-2xl shadow-lg' }

/** `name`: what stands in it, however large; the same name is the same thing for the movement. */
export function Frame({ name, role, side, style, children, className }: { name: string; role: Role; side: Side; style?: CSSProperties; className?: string; children: ReactNode }) {
  return (
    <div data-frame={name} data-role={role} data-side={role === 'small' ? side : undefined} inert={role === 'under'} className={cn('absolute overflow-hidden', place[role], role === 'small' && (side === 'left' ? 'left-3' : 'right-3'), className)} style={style}>
      <div data-inner className="absolute inset-0">
        {children}
      </div>
    </div>
  )
}

type Box = { x: number; y: number; w: number; h: number }
type Was = { box: Box; role: Role; side: Side; middle: number; copy?: HTMLElement }
type Snap = Map<string, Was> | null

const frames = (stage: HTMLElement) => [...stage.children].filter((x): x is HTMLElement => x instanceof HTMLElement && !!x.dataset.frame && !x.dataset.copy)

/** Where the middle of what is in it stands: a big one leaves room for the card over it. */
function middleOf(el: HTMLElement, box: Box, stage: HTMLElement) {
  if (el.dataset.role === 'small') return box.w / 2
  const css = getComputedStyle(stage), l = parseFloat(css.getPropertyValue('--card-l')) || 0, r = parseFloat(css.getPropertyValue('--card-r')) || 0
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return (l * rem + box.w - r * rem) / 2
}

/** What a view is told about the room it has (App.tsx, TopBar). */
const ROOM = ['--toolbar-top', '--pane-l', '--pane-r', '--row-l', '--row-h', '--edge-l', '--edge-r', '--ctl', '--ground']

/** What is there but not seen, because something is over it: no part of a picture. */
const UNDER = '[data-role="under"]'
/** A still picture of a frame: it looks the same, but does nothing. */
export function copyOf(el: HTMLElement) {
  const seen = (x: Element) => !x.parentElement?.closest(UNDER)
  // drawings say themselves how they get onto a copy (a map keeps nothing of what it drew)
  el.querySelectorAll('canvas').forEach((c) => seen(c) && c.dispatchEvent(new Event('beforecopy')))
  const copy = el.cloneNode(true) as HTMLElement
  const from = el.querySelectorAll<HTMLElement>('*'), to = copy.querySelectorAll<HTMLElement>('*')
  const scrolled: [HTMLElement, number, number][] = []
  from.forEach((x, i) => {
    if (x instanceof HTMLCanvasElement && x.width && x.height && seen(x)) {
      const c = to[i] as HTMLCanvasElement
      c.width = x.width
      c.height = x.height
      c.getContext('2d')?.drawImage(x, 0, 0)
    }
    if (x.scrollTop || x.scrollLeft) scrolled.push([to[i], x.scrollTop, x.scrollLeft])
  })
  copy.querySelectorAll(`video,iframe,audio,${UNDER}`).forEach((x) => x.remove())
  copy.dataset.copy = 'true'
  // it stays laid out as it was, wherever it is put
  const css = getComputedStyle(el)
  for (const name of ROOM) copy.style.setProperty(name, css.getPropertyValue(name))
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  return { copy, scroll: () => scrolled.forEach(([x, top, left]) => (x.scrollTop = top, (x.scrollLeft = left))) }
}

/** The picture at the top of a page, in the frame: its middle and how wide it is. Without one, or scrolled away: nothing. */
function heroOf(box: HTMLElement) {
  const el = box.querySelector<HTMLElement>('[data-hero] > :first-child')
  if (!el) return undefined
  const r = el.getBoundingClientRect(), at = box.getBoundingClientRect()
  return r.width && r.bottom > at.top ? { x: r.left + r.width / 2 - at.left, y: r.top + r.height / 2 - at.top, w: r.width } : undefined
}

const px = (v: number) => `${v}px`
const mix = (a: number, b: number, p: number) => a + (b - a) * p
const MOVED = ['left', 'top', 'width', 'height', 'right', 'bottom', 'maxWidth', 'borderRadius', 'boxShadow', 'zIndex', 'translate'] as const

/**
 * All frames. `layout` changes whenever one of them comes, goes or changes its place; `still`: this time
 * nothing moves (phone, a photo lies over all).
 */
export class PaneStage extends Component<{ layout: string; still?: boolean; /** one goes back: everything the other way round */ back?: boolean; className?: string; style?: CSSProperties; children: ReactNode }> {
  box = createRef<HTMLDivElement>()
  raf = 0
  clean: (() => void)[] = []
  scrolls = new WeakMap<HTMLElement, () => void>()

  getSnapshotBeforeUpdate(prev: PaneStage['props']): Snap {
    const stage = this.box.current
    if (!stage || prev.layout === this.props.layout || prev.still || this.props.still || matchMedia('(prefers-reduced-motion: reduce)').matches) return null
    const at = stage.getBoundingClientRect(), snap: Snap = new Map()
    for (const el of frames(stage)) {
      const r = el.getBoundingClientRect(), box = { x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height }
      const role = el.dataset.role as Role, was: Was = { box, role, side: el.dataset.side as Side, middle: middleOf(el, box, stage) }
      if (role !== 'under') {
        const { copy, scroll } = copyOf(el)
        was.copy = copy
        this.scrolls.set(copy, scroll)
      }
      snap.set(el.dataset.frame!, was)
    }
    this.stop()
    return snap
  }

  componentDidUpdate(_p: unknown, _s: unknown, snap: Snap) {
    if (snap) this.move(snap)
  }
  componentWillUnmount() {
    this.stop()
  }

  stop() {
    cancelAnimationFrame(this.raf)
    this.clean.splice(0).forEach((f) => f())
  }

  move(snap: Map<string, Was>) {
    const stage = this.box.current!, W = stage.clientWidth, steps: ((t: number) => void)[] = []
    const now = frames(stage), seen = now.filter((el) => el.dataset.role !== 'under')
    const was = (el: HTMLElement) => { const w = snap.get(el.dataset.frame!); return w?.role === 'under' ? undefined : w }
    const gone = [...snap].filter(([name, w]) => w.role !== 'under' && !seen.some((el) => el.dataset.frame === name))
    /** what was there only got something else in it: that has a movement of its own */
    const stays = (el: HTMLElement) => gone.some(([, w]) => w.role === el.dataset.role && (w.role === 'big' || w.side === el.dataset.side))
    /** something moves on, so what is new comes in next to it and does not just stand there */
    const pushes = seen.some((el) => { const w = was(el); return w && (w.role !== el.dataset.role || w.side !== el.dataset.side) })

    /** A copy of its own, in the place where it was. */
    const ghost = (w: Was, into: HTMLElement) => {
      const el = w.copy!
      for (const k of ['left', 'top', 'width', 'height'] as const) el.style[k] = px({ left: w.box.x, top: w.box.y, width: w.box.w, height: w.box.h }[k])
      Object.assign(el.style, { right: 'auto', bottom: 'auto', maxWidth: 'none' })
      into.append(el)
      this.scrolls.get(el)?.()
      this.clean.push(() => el.remove())
      return el
    }

    const big = seen.find((el) => el.dataset.role === 'big'), small = seen.find((el) => el.dataset.role === 'small')
    /** the card, if it was the big one until now and the other way round */
    const trade = big && small && was(big)?.role === 'small' && was(small)?.role === 'big' ? small : undefined
    const card = small?.offsetWidth ?? 0

    for (const el of seen) {
      const old = was(el), role = el.dataset.role as Role, side = el.dataset.side as Side
      const to: Box = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }, inner = el.querySelector<HTMLElement>(':scope > [data-inner]')!
      this.clean.push(() => {
        for (const k of MOVED) el.style[k] = ''
        inner.removeAttribute('style')
      })
      if (!old) {
        if (stays(el) && !pushes) continue
        if (role === 'big' && !pushes) continue
        // comes in from its side; the big one from the right, where the other one leaves room
        const way = role === 'big' ? (this.props.back ? -W : W) : side === 'left' ? -(to.x + to.w + 12) : W - to.x + 12
        steps.push((t) => (el.style.translate = `${mix(way, 0, ease(t))}px 0`))
        continue
      }
      if (old.role === role && old.side === side) continue
      const from = old.box, grows = to.w > from.w, copy = ghost(old, el)
      Object.assign(copy.style, { left: '0', top: '0', borderRadius: '0', boxShadow: 'none', zIndex: '2', translate: 'none' })
      Object.assign(el.style, { right: 'auto', bottom: 'auto', maxWidth: 'none' })
      Object.assign(inner.style, { right: 'auto', bottom: 'auto', width: px(to.w), height: px(to.h) })
      // what the two have in common: the picture of a page, else the middle at the top
      const first = heroOf(copy), end = middleOf(el, to, stage), middle = { x: old.middle, y: 0, w: 1 }
      let a = middle, b = { x: end, y: 0, w: 1 }, size = 1, looks = 0
      const look = () => {
        inner.style.transform = ''
        const last = first && heroOf(inner)
        if (last) [a, b, size] = [first, last, last.w / first.w]
      }
      copy.style.transformOrigin = inner.style.transformOrigin = '0 0'
      steps.push((t) => {
        // a page needs a moment until everything in it has found its place
        if (looks++ < 5) look()
        const p = ease(t), at = frame(p, t) ?? { x: mix(from.x, to.x, p), right: mix(from.x + from.w, to.x + to.w, p) }, y = mix(from.y, to.y, p)
        const lifted = role === 'small' && old.role === 'small' ? 1 : grows ? 1 - p : p
        Object.assign(el.style, { left: px(at.x), top: px(y), width: px(at.right - at.x), height: px(mix(from.h, to.h, p)) })
        el.style.borderRadius = px(16 * Math.min(1, lifted * 1.6))
        el.style.boxShadow = `0 10px 24px -6px rgb(0 0 0 / ${0.16 * lifted})`
        // goes from where it was to where it is going to be, as large as it is on the way
        const x0 = mix(from.x + a.x, to.x + b.x, p) - at.x, y0 = mix(from.y + a.y, to.y + b.y, p) - y, k = mix(1, size, p)
        copy.style.transform = `translate(${x0 - a.x * k}px,${y0 - a.y * k}px) scale(${k})`
        inner.style.transform = `translate(${x0 - (b.x * k) / size}px,${y0 - (b.y * k) / size}px) scale(${k / size})`
        copy.style.opacity = String(1 - Math.min(1, t / 0.28))
      })

      /** When the two change places, one edge between them goes from one side to the other. At last the big one goes on below the card. */
      function frame(p: number, t: number) {
        if (!trade) return undefined
        const left = trade.dataset.side === 'left', gap = 12, edge = left ? mix(W - card - 2 * gap, card + gap, p) : mix(card + 2 * gap, W - card - gap, p)
        const under = Math.min(1, Math.max(0, (t - 0.5) / 0.5)) ** 2
        if (left) return role === 'small' ? { x: mix(0, to.x, p), right: edge } : { x: mix(edge + gap, 0, under), right: mix(from.x + from.w, W, p) }
        return role === 'small' ? { x: edge, right: mix(W, to.x + to.w, p) } : { x: mix(from.x, 0, p), right: mix(edge - gap, W, under) }
      }
    }

    for (const [, w] of gone) {
      // the big one that was there lies under what comes, until that is there
      if (w.role === 'big') {
        if (!pushes) continue
        ghost(w, stage).style.zIndex = '0'
        continue
      }
      if (seen.some((el) => !was(el) && el.dataset.role === 'small' && el.dataset.side === w.side)) continue
      const el = ghost(w, stage), way = w.side === 'left' ? -(w.box.x + w.box.w + 12) : W - w.box.x + 12
      steps.push((t) => (el.style.translate = `${mix(0, way, ease(t))}px 0`))
    }
    if (!steps.length) return this.stop()

    let start = 0
    const frame = (time: number) => {
      // begins when the first picture is really there, however long the new layout took
      start ||= time
      const t = Math.min(1, (time - start) / TIME)
      for (const f of steps) f(t)
      if (t < 1) this.raf = requestAnimationFrame(frame)
      else this.stop()
    }
    stage.parentElement!.dataset.panes = 'moving'
    this.clean.push(() => delete stage.parentElement?.dataset.panes)
    for (const f of steps) f(0)
    this.raf = requestAnimationFrame(frame)
  }

  render() {
    const { className, style, children, layout } = this.props
    return (
      <div ref={this.box} data-stage={layout} className={cn('absolute inset-0 isolate overflow-hidden', className)} style={style}>
        {children}
      </div>
    )
  }
}
