import { feelMenu } from '@/lib/haptics'
import { safeCollisionPadding } from '@/lib/safeArea'
import { LONE_MENU, pickAt } from './picks'

/*
 * Holding something, as on an iPhone. Whatever has a menu (a right click, a long press) gets a little smaller as soon as a
 * finger lies on it. Once the menu is open, a copy of it moves to the edge of the menu it opened from, above or below; what
 * stays behind is pale, so one sees where it came from. Closing brings it back.
 *
 * It is the same for everything that opens with ContextMenuContent (ui/menu.tsx), nobody has to ask for it. What is lifted is
 * found by itself; `data-lift` names something else than what was hit. A drawing (`data-picks-own`) that has things which are
 * no elements puts one in their place for as long as it takes (`standIns`).
 */

/** So long a press may last before it ends by itself: no menu came, in ms. The menu opens after 500. */
const HOLD = 500, NO_MENU_AFTER = 750
/** So far a finger may slip, in px. */
const SLOP = 10
/** Between it and its menu, and around it where it has no ground of its own, in px. */
const GAP = 8, PAD = 8
/** What stays behind. */
const LEFT = { saturate: 0.5, opacity: 0.5, blur: 2 }
/** It is never higher than this part of the screen, and gets this much smaller before its menu makes room. */
const HIGHEST = 0.4, SMALLER = 0.6
/** A picture is at least this large there, in px: one sees what it is. */
const PICTURE = 56

const SPRING = 'linear(0, 0.35 9%, 0.78 19%, 1.02 29%, 1.03 37%, 1.015 50%, 0.998 65%, 1)'
const spring = () => (CSS.supports('transition-timing-function', 'linear(0, 1)') ? SPRING : 'cubic-bezier(0.3, 1.2, 0.5, 1)')
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** An element that stands for something in a drawing; `done`: it is no longer needed. */
export type StandIn = { el: HTMLElement; done: () => void }
const drawings = new WeakMap<Element, (x: number, y: number) => StandIn | undefined>()
/** A drawing says what lies at a point of the window. */
export const standIns = (drawing: Element, at: (x: number, y: number) => StandIn | undefined) => void drawings.set(drawing, at)

type Held = { el: HTMLElement; done?: () => void; x: number; y: number; press?: Animation; timer?: number }
let held: Held | undefined, byFinger = false, /** it still lies on the screen */ down = false

/** On the map the marker itself is moved by the map, and larger than what one sees of it. */
const MARKERS = '.map-pin,.map-needle,.map-photo,.map-sheet', IN_MARKER = '.map-grow,.map-needle-pin,.map-photo-lift,.map-fold'

/** What is held at a point: whatever the menu that opens there is about. */
function find(t: Element | null, x: number, y: number): Pick<Held, 'el' | 'done'> | undefined {
  if (!t || t.closest('input,textarea,[contenteditable=true],[data-lifted]')) return
  const named = t.closest<HTMLElement>('[data-lift]'), drawing = t.closest('[data-picks-own]')
  if (named) return { el: named }
  if (drawing) {
    const marker = t.closest<HTMLElement>(MARKERS), el = marker ? (marker.querySelector<HTMLElement>(IN_MARKER) ?? marker) : t.closest<HTMLElement>('[data-person]')
    return el ? { el } : t.closest('canvas') ? drawings.get(drawing)?.(x, y) : undefined
  }
  const pick = pickAt(t), own = t.closest<HTMLElement>('[data-slot=context-menu-trigger]')
  let el = pick && !pick.closest(LONE_MENU) ? pick : own
  // a button that only shows this one, as a row does, is meant as a whole
  const button = el === pick && el?.dataset.pick === undefined ? el?.closest<HTMLElement>('button:not(.glass-float)') : undefined
  if (button && button.querySelectorAll('[data-person-menu]').length < 2) el = button
  if (el && getComputedStyle(el).display === 'contents') el = el.firstElementChild as HTMLElement | null
  // a whole page is not taken into the hand
  return el && el.getBoundingClientRect().height < innerHeight * 0.8 ? { el } : undefined
}

/** A few pixels, whatever its size. */
const pressed = (el: HTMLElement) => 1 - Math.min(0.1, Math.max(0.025, 10 / Math.max(el.offsetWidth, el.offsetHeight, 1)))

function press(h: Held) {
  if (still()) return
  // added to what its own transform is, so it stays where the map or a list has put it
  const inline = getComputedStyle(h.el).display === 'inline'
  h.press = h.el.animate(inline ? { opacity: [1, 0.6] } : { transform: ['scale(1)', `scale(${pressed(h.el)})`] }, { duration: HOLD, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)', fill: 'forwards', composite: inline ? 'replace' : 'add' })
}

/** No menu, or not yet: it is as large as before. `atOnce`: something else begins with it. */
function release(atOnce = false) {
  const h = held
  if (!h) return
  clearTimeout(h.timer)
  const p = h.press
  h.press = undefined
  if (h.done) held = undefined
  if (!p || (atOnce && h.done)) return void (p?.cancel(), h.done?.())
  p.updatePlaybackRate(-2.5)
  p.play()
  p.onfinish = () => (p.cancel(), h.done?.())
}

if (typeof window !== 'undefined') {
  const on = { capture: true, passive: true }
  addEventListener('pointerdown', (e) => {
    release()
    held = undefined
    down = byFinger = e.pointerType !== 'mouse'
    if (!byFinger || !e.isPrimary) return
    const found = find(e.target as Element, e.clientX, e.clientY)
    if (!found) return
    held = { ...found, x: e.clientX, y: e.clientY, timer: window.setTimeout(release, NO_MENU_AFTER) }
    press(held)
  }, on)
  addEventListener('pointermove', (e) => held?.press && Math.hypot(e.clientX - held.x, e.clientY - held.y) > SLOP && release(true), on)
  addEventListener('pointerup', () => {
    down = false
    if (held?.press) release()
  }, on)
  // it scrolls
  addEventListener('pointercancel', () => {
    down = false
    if (held?.press) release(true)
  }, on)
  addEventListener('contextmenu', (e) => {
    const t = e.target as Element
    // Android sends one for a long press as well; and the menu that serves all others is asked through an element without a size (PersonMenus)
    if (byFinger || !t.getClientRects().length) return
    release(true)
    const found = find(t, e.clientX, e.clientY)
    held = found && { ...found, x: e.clientX, y: e.clientY, timer: window.setTimeout(release, NO_MENU_AFTER) }
  }, on)
}

// ---------------------------------------------------------------- the copy

/** What a copy takes along: outside of its place some of it would be different (the width of a list, colours that are handed down). */
const LOOK = 'display,position,top,right,bottom,left,z-index,box-sizing,width,height,min-width,min-height,max-width,max-height,padding,margin,overflow,visibility,opacity,order,flex-direction,flex-wrap,flex-grow,flex-shrink,flex-basis,row-gap,column-gap,align-items,align-self,align-content,justify-content,justify-items,justify-self,grid-template-columns,grid-template-rows,grid-area,transform,translate,rotate,scale,transform-origin,color,background-color,background-image,background-size,background-position,background-repeat,background-clip,border-width,border-style,border-color,border-radius,box-shadow,outline-width,outline-style,outline-color,outline-offset,filter,clip-path,mix-blend-mode,isolation,object-fit,object-position,aspect-ratio,vertical-align,font-family,font-size,font-weight,font-style,font-feature-settings,font-variant-numeric,line-height,letter-spacing,text-align,text-transform,text-decoration,text-overflow,white-space,word-break,overflow-wrap'.split(',')
const PAINT = ['fill', 'stroke', 'stroke-width', 'opacity', 'color']
const NAMES = ['id', 'name', 'data-pick', 'data-picked', 'data-person-menu', 'data-person', 'data-media', 'data-pile', 'data-ref', 'data-slot', 'data-lift']

function copyOf(from: HTMLElement) {
  const copy = from.cloneNode(true) as HTMLElement
  const look = (a: Element, b: Element) => {
    const css = getComputedStyle(a), style = (b as HTMLElement).style
    // a text that is cut after some lines is only that with the display it has in its class
    const cut = !['', 'none'].includes(css.getPropertyValue('-webkit-line-clamp'))
    for (const p of a instanceof SVGElement && a.localName !== 'svg' ? PAINT : LOOK) if (!(cut && p === 'display')) style.setProperty(p, css.getPropertyValue(p), 'important')
    style.setProperty('transition', 'none', 'important')
    style.setProperty('animation', 'none', 'important')
    for (const name of NAMES) b.removeAttribute(name)
    if (b instanceof HTMLImageElement) [b.loading, b.decoding] = ['eager', 'sync']
    if (b instanceof HTMLInputElement) [b.value, b.checked] = [(a as HTMLInputElement).value, (a as HTMLInputElement).checked]
    if (b instanceof HTMLCanvasElement && b.width && b.height) b.getContext('2d')?.drawImage(a as HTMLCanvasElement, 0, 0)
    for (let i = 0; i < a.children.length; i++) look(a.children[i], b.children[i])
  }
  look(from, copy)
  const plain = { position: 'static', margin: '0', translate: 'none', rotate: 'none', scale: 'none', transform: 'none', opacity: '1' }
  for (const [p, v] of Object.entries(plain)) copy.style.setProperty(p, v, 'important')
  // words in a text
  if (getComputedStyle(from).display === 'inline') for (const [p, v] of [['display', 'inline-block'], ['width', 'max-content'], ['height', 'auto'], ['white-space', 'nowrap']]) copy.style.setProperty(p, v, 'important')
  return copy
}

/** Whether it can stand anywhere as it is: a picture, or something with a ground of its own. */
function isSolid(el: HTMLElement) {
  if (el.matches(IN_MARKER)) return true
  const css = getComputedStyle(el), alpha = /^(?:transparent|.*\/ ([\d.]+)\)|rgba\(.*, ([\d.]+)\))$/.exec(css.backgroundColor)
  return !alpha || Number(alpha[1] ?? alpha[2] ?? 0) > 0.9 || (css.overflow !== 'visible' && css.borderRadius !== '0px') || !el.innerText.trim()
}

/** Where something is, its middle, and how much larger than it is by itself. */
function placeOf(el: HTMLElement) {
  const r = el.getBoundingClientRect(), css = getComputedStyle(el), turned = css.rotate !== 'none' || (css.transform !== 'none' && Math.abs(new DOMMatrix(css.transform).b) > 0.001)
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, zoom: turned || !el.offsetWidth || css.display === 'inline' ? 1 : r.width / el.offsetWidth }
}

type At = { /** its middle */ x: number; y: number; s: number }

/** At the edge of the menu that is where one pressed; undefined: there is no room at all. `shift`: so far the menu moves. */
function beside(menu: DOMRect, from: { x: number; w: number }, size: { w: number; h: number }, y: number, scale: number): (At & { shift: number }) | undefined {
  const room = safeCollisionPadding(), wide = innerWidth - room.left - room.right
  const s = Math.min(scale, wide / size.w, (innerHeight * HIGHEST) / size.h), full = size.h * s, least = Math.min(full, Math.max(72, full * SMALLER))
  const over = menu.top - room.top - GAP, under = innerHeight - room.bottom - menu.bottom - GAP
  const opensDown = Math.abs(menu.top - y) <= Math.abs(menu.bottom - y)
  /** how high it can be there, if the menu goes as far out of the way as it has to and can */
  const give = (here: number, there: number) => Math.min(Math.max(0, least - here), Math.max(0, there + GAP))
  const up = over + give(over, under), down = under + give(under, over)
  const above = opensDown ? up >= least || up >= down : down < least && up > down
  const shift = above ? give(over, under) : -give(under, over), h = Math.min(full, above ? up : down)
  if (h < Math.min(full, 24)) return
  const k = h / size.h, w = size.w * k, mid = menu.left + menu.width / 2
  // wider than the menu: it stays as far to the side as it was, and reaches over all of the menu. Narrower: at the nearer side of it
  const part = Math.min(1, Math.max(0, (mid - (from.x - from.w / 2)) / from.w))
  const l = w >= menu.width ? Math.min(menu.left, Math.max(menu.right - w, mid - part * w)) : from.x < mid ? menu.left : menu.right - w
  const left = Math.max(room.left, Math.min(innerWidth - room.right - w, l))
  return { x: left + w / 2, y: above ? menu.top + shift - GAP - h / 2 : menu.bottom + shift + GAP + h / 2, s: k, shift }
}

/** The finger that opened a menu is still down: that it lifts, maybe beside the menu, must not close it. */
function letGo() {
  const stop = new AbortController(), on = { capture: true, passive: false, signal: stop.signal }
  addEventListener('touchend', (e) => {
    if (e.cancelable) e.preventDefault()
    stop.abort()
  }, on)
  addEventListener('pointerdown', () => stop.abort(), on)
}

/** What is on its way back: the next one does not wait for it. */
const flying = new Set<() => void>()

/** Lifts what is held over the menu that has just opened. Gives what brings it back. */
function lift(popup: HTMLElement) {
  const h = held, positioner = popup.parentElement
  held = undefined
  if (byFinger) letGo()
  // a tap on a button may open it as well
  if (down) feelMenu()
  if (!h) return
  clearTimeout(h.timer)
  for (const end of [...flying]) end()
  const { el } = h, from = h.press && getComputedStyle(el).display !== 'inline' ? pressed(el) : 1
  h.press?.cancel()
  const at = placeOf(el)
  if (!positioner || !el.isConnected || !at.w) return void h.done?.()

  const layer = document.createElement('div'), calm = still(), solid = isSolid(el), copy = copyOf(el)
  layer.className = 'lifted'
  layer.dataset.lifted = solid ? 'solid' : ''
  layer.setAttribute('aria-hidden', 'true')
  layer.inert = true
  const ground = document.createElement('div')
  if (!solid) layer.append(ground)
  layer.append(copy)
  // below the menu and what opens out of it, above everything else
  const home = positioner.closest('[data-base-ui-portal]') ?? positioner
  home.before(layer)
  const own = { w: layer.offsetWidth, h: layer.offsetHeight }, css = getComputedStyle(el)
  const pad = { x: solid || parseFloat(css.paddingLeft) >= PAD ? 0 : PAD, y: solid || parseFloat(css.paddingTop) >= PAD / 2 ? 0 : PAD }
  ground.style.inset = `${-pad.y}px ${-pad.x}px`
  const move = ({ x, y, s }: At) => `translate(${x - (own.w * s) / 2}px, ${y - (own.h * s) / 2}px) scale(${s})`
  const fade = (x: Element, to: number, duration: number) => x.animate({ opacity: [Number(getComputedStyle(x).opacity), to] }, { duration, fill: 'forwards', easing: 'ease-out' })

  layer.style.transform = move({ ...at, s: at.zoom * from })
  if (calm) layer.style.opacity = '0'
  else if (!solid) fade(ground, 1, 200)
  const filter = css.filter === 'none' ? '' : `${css.filter} `
  const left = el.animate([{}, { filter: `${filter}saturate(${LEFT.saturate}) blur(${LEFT.blur}px)`, opacity: Number(css.opacity) * LEFT.opacity }], { duration: calm ? 0 : 200, fill: 'forwards', easing: 'ease-out' })

  let target = '', shifted = 0, frame = 0, seen = 0, over = false, back = false
  const go = (to: string, duration: number, easing: string) => {
    const now = getComputedStyle(layer).transform
    layer.getAnimations().forEach((a) => a.cancel())
    layer.style.transform = to
    return layer.animate({ transform: [now, to] }, { duration: calm ? 0 : duration, easing })
  }
  const end = () => {
    if (over) return
    over = true
    cancelAnimationFrame(frame)
    watch.disconnect()
    removeEventListener('resize', place)
    flying.delete(end)
    layer.remove()
    left.cancel()
    h.done?.()
  }
  function place() {
    if (back || !positioner) return
    const r = positioner.getBoundingClientRect(), menu = new DOMRect(r.left, r.top - shifted, r.width, r.height)
    if (!menu.height) return
    const to = beside(menu, at, { w: own.w + 2 * pad.x, h: own.h + 2 * pad.y }, h!.y, Math.max(1, at.zoom, solid ? PICTURE / Math.max(own.w, own.h) : 0))
    if (!to) return end()
    shifted = to.shift
    positioner.style.translate = shifted ? `0 ${shifted}px` : ''
    const next = move(to)
    if (next === target) return
    target = next
    go(next, 420, spring())
    if (calm && layer.style.opacity === '0') {
      layer.style.opacity = '1'
      layer.animate({ opacity: [0, 1] }, 150)
    }
  }
  // the menu finds its place only after it is there
  const look = () => {
    place()
    if (++seen < 4) frame = requestAnimationFrame(look)
  }
  const watch = new ResizeObserver(place)
  watch.observe(positioner)
  addEventListener('resize', place)
  frame = requestAnimationFrame(look)

  return () => {
    if (back || over) return
    back = true
    cancelAnimationFrame(frame)
    flying.add(end)
    const home = el.isConnected ? placeOf(el) : undefined
    // what one chose in the menu took it away
    if (!home?.w || calm) return void (fade(layer, 0, 120).onfinish = end)
    if (!solid) fade(ground, 0, 240)
    left.updatePlaybackRate(-0.85)
    left.play()
    go(move({ ...home, s: home.zoom }), 240, 'cubic-bezier(0.3, 0, 0.1, 1)').onfinish = end
  }
}

const open = new Map<HTMLElement, { kept: boolean; close?: () => void }>()
/** The ref of a context menu's popup: as long as it is open, what it is about stands beside it. */
export function liftOver(popup: HTMLElement | null) {
  if (!popup) return
  // React may give it away and back at once (StrictMode)
  const before = open.get(popup), mine = before ?? { kept: true, close: undefined as (() => void) | undefined }
  mine.kept = true
  const leave = () => {
    mine.kept = false
    queueMicrotask(() => mine.kept || (open.delete(popup), mine.close?.()))
  }
  if (before) return leave
  open.set(popup, mine)
  let back = lift(popup)
  // it stays on the page while it fades, and may open again elsewhere before it is gone
  const watch = new MutationObserver(() => {
    if (popup.hasAttribute('data-open')) return void (held && (back?.(), (back = lift(popup))))
    back?.()
    back = undefined
  })
  mine.close = () => {
    watch.disconnect()
    back?.()
  }
  watch.observe(popup, { attributes: true, attributeFilter: ['data-open'] })
  return leave
}
