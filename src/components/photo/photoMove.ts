import type { Media } from '@/model/media'
import type { Origin } from './open'

/** Flies a picture from one place to another, over everything in `root`. */
export async function fly(root: HTMLElement, src: string, from: Origin, to: Origin) {
  const base = root.getBoundingClientRect()
  const el = document.createElement('div'), img = document.createElement('img')
  el.style.cssText = 'position:absolute;z-index:5;overflow:hidden;border-style:solid;pointer-events:none;box-sizing:border-box'
  img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'
  img.src = src
  el.append(img)
  root.append(el)
  const key = (o: Origin) => ({ left: `${o.x - base.left}px`, top: `${o.y - base.top}px`, width: `${o.w}px`, height: `${o.h}px`, borderRadius: `${o.radius}px`, borderWidth: `${o.border ?? 0}px`, borderColor: o.color ?? from.color ?? to.color ?? 'white', transform: `rotate(${o.rotate}deg)` })
  await el.animate([key(from), key(to)], { duration: calm() ? 1 : 420, easing: EASE, fill: 'both' }).finished.catch(() => {})
  return el
}
export const frames = (n: number) => new Promise<void>((done) => {
  const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done())
  step(n)
})
export const rectOf = (el: HTMLElement): Origin => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height, rotate: 0, radius: 0 }
}

export type Pose = { /** paging */ off: number; x: number; y: number; s: number; /** being pulled away: 0…1 */ gone: number }
export const REST: Pose = { off: 0, x: 0, y: 0, s: 1, gone: 0 }
export const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
/** phone, what is known about it is open: how much of the height the photo has */
export const HERO = 0.46
/** how far something this fast (px/ms) would still glide: 0.998 a millisecond, like scrolling on iOS */
export const GLIDE = 499
/** what floats over the photo on a phone */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** How wide a picture is where it is seen whole; tiny ones are not blown up to the whole screen. */
export function fitWidth(m: Media, w: number, h: number, ratio = m.w && m.h ? m.w / m.h : 1.5) {
  return Math.min(w, h * ratio, m.w ? Math.max(m.w * 1.5, 320) : Infinity)
}

/** The strip of small pictures below. */
export type Sizes = { /** of all but the open one */ thumb: number; high: number; gap: number; /** around the open one */ air: number }
export const LARGE: Sizes = { thumb: 28, high: 40, gap: 2, air: 6 }, SMALL: Sizes = { thumb: 20, high: 30, gap: 3, air: 11 }
