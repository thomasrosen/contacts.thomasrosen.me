import { animate } from 'motion'
import { flushSync } from 'react-dom'
import { movesOn, nextStep, STEP_KEYS, stepOf, useUi, type Moves, type Step } from '@/state/ui'
import { useDialogs } from '@/lib/topLayer'
import { personMenuBusy } from './PersonActions'
import { copyOf } from './Panes'
import { calm, frames } from './photo/photoMove'

/*
 * Phone: a finger from the left edge goes one step back, one from the right edge one on, as the buttons do (StepsBar).
 * What that step does to the screen follows the finger, and goes on or back by itself when it lets go:
 * - the sheet goes down, or comes up
 * - a photo gets smaller and flies to where it was small (PhotoViewer.tsx)
 * - a page or a file slides aside from what lies under it, which was there all the time
 * - anything else is another view: the step is taken at once and what was there goes as a still picture (copyOf).
 *   Should the finger take it back, so is the step
 * Everything further in belongs to what is there: paging photos and recipes, the map, lists that scroll sideways.
 */

/** So far from the edge a finger may come down, in px. */
const EDGE = 24
/** So far it goes until it is clear where to, in px. What lies there learns nothing of it until then. */
const SLOP = 5
/** What lies below goes along by this part of the width. */
const ALONG = 0.3
/** How dark that gets. */
const SHADE = 0.22
/** Faster than this it is a flick, in px per ms; further than this part of the way it needs none. */
const FLICK = 0.3, ENOUGH = 0.45

// ---------------------------------------------------------------- an open photo

type Pulled = { ready: () => boolean; start: () => void; /** part of the way, and how far the finger went */ move: (part: number, dx: number, dy: number) => void; end: (away: boolean) => void }
let photo: Pulled | undefined
/** The open photo says how it is pulled away. */
export function photoPulled(p: Pulled) {
  photo = p
  return () => void (photo === p && (photo = undefined))
}

// ---------------------------------------------------------------- what moves

/** `out`: 0 what lies on top is all that is seen … 1 it is gone. */
type Motion = { /** where `out` begins: 0 on the way back, 1 on the way on */ from: 0 | 1; move: (out: number, dx: number, dy: number) => void; /** the finger let go and everything has arrived */ done: (taken: boolean) => void | Promise<void>; /** goes on by itself after the finger */ own?: (taken: boolean) => void }

const root = document.documentElement
/** What scrolls in an open file, also a recipe card by card. */
const READS = '[data-doc-scroll],[data-paged]'
const main = () => document.querySelector<HTMLElement>('.app-frame > main')
const live = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((x) => !x.closest('[data-copy]'))
const sheet = () => live('[data-page-sheet]:not([data-under])')
/** the one an open photo or file was opened from */
const sheetBelow = () => live('[data-page-sheet][data-under]')
const overlay = () => live('main > [data-document], main > [data-photo-viewer]')
const pageFrame = () => live('[data-stage] > [data-frame^="page|"]')

/** It is there already, and does not come in once more by itself. */
function stand(box: HTMLElement | undefined) {
  for (const el of box ? [box, ...box.querySelectorAll<HTMLElement>('.animate-in')] : []) if (el.matches('.animate-in')) el.style.animation = 'none'
}
const shadeBefore = (el: HTMLElement) => {
  const shade = document.createElement('div')
  shade.className = 'swipe-shade'
  shade.style.zIndex = getComputedStyle(el).zIndex
  el.before(shade)
  return shade
}
/** As in iOS: one goes with the finger, the other comes from a bit aside below it. */
const slide = (top: (HTMLElement | undefined)[], below: (HTMLElement | undefined)[], shade: HTMLElement | undefined) => (out: number) => {
  const w = innerWidth
  for (const el of top) if (el) el.style.translate = `${out * w}px 0`
  for (const el of below) if (el) el.style.translate = `${-ALONG * w * (1 - out)}px 0`
  if (shade) shade.style.opacity = String(SHADE * (1 - out))
}
const lower = (out: number) => {
  const el = sheet()
  if (el) el.style.translate = `0 calc(${out} * (100% + 24px - var(--drawer-snap-point-offset, 0px)))`
}
const rest = (...list: (HTMLElement | undefined)[]) => list.forEach((el) => el && (el.style.translate = ''))

/** A still picture of some elements, laid out in a box of their own. */
function still(list: (HTMLElement | undefined)[], className: string) {
  const box = document.createElement('div'), copies = list.flatMap((el) => (el ? [copyOf(el)] : []))
  box.className = className
  box.dataset.copy = 'true'
  box.append(...copies.map((c) => c.copy))
  return { box, scroll: () => copies.forEach((c) => c.scroll()) }
}

/** Takes the step; what it gives takes it back. Everything else that was written down meanwhile stays, as how far a list was scrolled. */
function take(dir: 1 | -1) {
  const was = useUi.getState(), before = Object.fromEntries(STEP_KEYS.map((k) => [k, was[k]]))
  flushSync(() => (dir < 0 ? was.goBack() : was.goForward()))
  return () => flushSync(() => useUi.setState(before))
}

function motion(dir: 1 | -1, here: Step, to: Step): Motion {
  const from = dir < 0 ? 0 : 1, back = dir < 0
  let moves: Moves = movesOn(here, to, dir)
  // what is known about a file stands in the sheet: that does not close then, it shows that again
  const about = (s: Step) => live('main > [data-document]') && s.panel.at(-1)?.kind === 'photo'
  if (moves === 'sheet-down' && about(to)) moves = 'sheet'
  if (moves === 'sheet-up' && sheet()) moves = 'sheet'

  if (back && here.photo && !to.photo && photo?.ready()) {
    const it = photo
    it.start()
    return { from, move: (out, dx, dy) => it.move(out, dx, dy), own: (taken) => it.end(taken), done: () => {} }
  }

  if (moves === 'sheet-down' && sheet()) {
    return {
      from,
      move: lower,
      done: async (taken) => {
        const el = sheet()
        if (taken) {
          take(dir)
          await frames(5)
        }
        rest(el)
      },
    }
  }

  if (moves === 'sheet-up') {
    const undo = take(dir)
    return {
      from: 1,
      move: (out) => lower(back ? 1 - out : out),
      done: async (taken) => {
        const el = sheet()
        if (!taken) {
          undo()
          await frames(5)
        }
        rest(el)
      },
    }
  }

  if (moves === 'sheet' && sheet()) {
    const box = sheet()!, now = box.querySelector<HTMLElement>(':scope > [data-slot=drawer-content]')!
    const { box: old, scroll } = still([now], 'swipe-still')
    for (const el of [old, now]) el.style.background = 'var(--muted)'
    Object.assign((old.firstElementChild as HTMLElement).style, { height: '100%' })
    if (back) now.after(old)
    else now.before(old)
    scroll()
    const undo = take(dir), shade = shadeBefore(back ? old : now)
    stand(now)
    return {
      from,
      move: slide([back ? old : now], [back ? now : old], shade),
      done: async (taken) => {
        if (!taken) {
          rest(old)
          now.after(old)
          undo()
          stand(now)
        }
        rest(now)
        if (!taken) await frames(4)
        now.style.background = ''
        old.remove()
        shade.remove()
      },
    }
  }

  if (moves === 'over') {
    const undo = back ? undefined : take(dir), top = (back ? here : to).photo ? overlay() : pageFrame(), up = sheet()
    if (top) {
      if (!back) stand(top)
      const stage = live('[data-stage]')!, below = top.parentElement === stage ? [...stage.children].filter((x): x is HTMLElement => x !== top && x instanceof HTMLElement) : [stage, sheetBelow()]
      const shade = shadeBefore(top)
      return {
        from,
        move: slide([top, up], below, shade),
        done: async (taken) => {
          if (taken && back) take(dir)
          if (!taken) undo?.()
          shade.remove()
          rest(...below)
          // a sheet that closes is not seen once more on its way
          if (up && taken && back) await frames(5)
          rest(top, up)
        },
      }
    }
    // it could not be drawn: the step is taken, without a picture of it
    return { from, move: () => {}, done: (taken) => void (taken ? undefined : undo?.()) }
  }

  // nothing of a sheet under a photo is to be seen: the frame is moved as a whole, and that would lie over it
  root.dataset.swipes = 'all'
  const frame = main()!, { box: old, scroll } = still([frame, sheet()], 'swipe-still')
  Object.assign((old.firstElementChild as HTMLElement).style, { position: 'absolute', inset: '0' })
  const layer = document.createElement('div'), shade = document.createElement('div')
  layer.className = 'app-frame overflow-hidden'
  layer.dataset.copy = 'true'
  shade.className = 'swipe-shade'
  shade.style.zIndex = 'auto'
  if (back) {
    // over the sheet, under what lies over everything
    layer.style.zIndex = '60'
    layer.append(shade, old)
    document.body.append(layer)
  } else {
    layer.style.position = 'absolute'
    layer.append(old, shade)
    frame.before(layer)
  }
  scroll()
  // views and pages know how far they were scrolled, an open file does not
  const reading = [...frame.querySelectorAll<HTMLElement>(READS)].map((el) => [el.scrollTop, el.scrollLeft])
  const undo = take(dir), anew = here.view !== to.view || reading.length > 0
  const settle = () => (stand(frame), stand(sheet()))
  settle()
  return {
    from,
    move: (out) => {
      const now = [frame, sheet()]
      slide(back ? [old] : now, back ? now : [old], shade)(out)
    },
    done: async (taken) => {
      if (!taken) {
        rest(old)
        shade.remove()
        Object.assign(layer.style, { position: '', zIndex: '60' })
        document.body.append(layer)
        scroll()
        undo()
        settle()
      }
      rest(frame, sheet())
      // it is made anew, under its picture
      for (let left = taken ? 0 : anew ? 16 : 4; left > 0; left--) {
        frame.querySelectorAll<HTMLElement>(READS).forEach((el, i) => reading[i] && ([el.scrollTop, el.scrollLeft] = reading[i]))
        await frames(1)
      }
      layer.remove()
    },
  }
}

// ---------------------------------------------------------------- the finger

type Finger = { id: number; target: Element; dir: 1 | -1; x: number; y: number; /** it is ours */ on: boolean; motion?: Motion; begin?: number; dx: number; dy: number; t: number; speed: number; w: number }

/** Nothing else is open that a finger could mean. */
const free = (target: Element) =>
  !!target.closest('main,[data-page-sheet],[data-top-layer]') && !target.closest('[role=dialog]:not([data-page-sheet]),[role=alertdialog],[data-held],input[type=range]') &&
  !root.hasAttribute('data-covered') && !useDialogs.getState().n && !useUi.getState().searching && !personMenuBusy()

/** Listens until what it gives is called. */
export function edgeSwipe() {
  const over = new AbortController(), on = { capture: true, signal: over.signal }, early = { ...on, passive: false }
  let finger: Finger | undefined
  /** ends what still moves by itself */
  let hurry: (() => void) | undefined
  /** what is listened to on the finger's own element */
  let its: AbortController | undefined

  const begin = (f: Finger) => {
    cancelAnimationFrame(f.begin ?? 0)
    f.begin = undefined
    const ui = useUi.getState(), to = nextStep(ui, f.dir)
    if (!to) return
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    root.dataset.swipes = ''
    f.motion = motion(f.dir, stepOf(ui), to)
    draw(f)
  }
  /** part of the way the finger has made */
  const part = (f: Finger) => Math.min(1, Math.max(0, (-f.dir * f.dx) / f.w))
  const draw = (f: Finger) => f.motion?.move(f.motion.from ? 1 - part(f) : part(f), f.dx, f.dy)

  const end = (f: Finger, go: boolean, speed: number) => {
    if (f.begin !== undefined) begin(f)
    const m = f.motion
    if (!m) return
    let over = false
    const done = async () => {
      if (over) return
      over = true
      hurry = undefined
      await m.done(go)
      // another one may be on its way by now
      if (!finger?.motion && !hurry) delete root.dataset.swipes
    }
    if (m.own) {
      m.own(go)
      return void done()
    }
    const at = part(f), to = go ? 1 : 0
    const run = animate(at, to, {
      ...(calm() ? { duration: 0 } : { type: 'spring' as const, stiffness: 320, damping: 36, velocity: (speed * 1000) / f.w, restDelta: 0.002, restSpeed: 0.02 }),
      onUpdate: (p) => !over && m.move(m.from ? 1 - Math.min(1, Math.max(0, p)) : Math.min(1, Math.max(0, p)), f.dx, f.dy),
      onComplete: () => void done(),
    })
    hurry = () => {
      run.stop()
      m.move(m.from ? 1 - to : to, f.dx, f.dy)
      void done()
    }
  }

  const look = (e: TouchEvent) => {
    const f = finger, t = f && [...e.changedTouches].find((t) => t.identifier === f.id)
    if (!f || !t) return
    const dx = t.clientX - f.x, dy = t.clientY - f.y
    if (!f.on) {
      if (Math.hypot(dx, dy) < SLOP) return e.stopImmediatePropagation()
      // up or down, out of the screen, two fingers, or the browser scrolls already
      if (-f.dir * dx <= Math.abs(dy) || e.touches.length > 1 || !e.cancelable || !free(f.target)) return void (finger = undefined)
      f.on = true
      hurry?.()
      // whoever heard of it going down forgets it
      f.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: pointer, pointerType: 'touch', isPrimary: true }))
      if (typeof TouchEvent === 'function') f.target.dispatchEvent(new TouchEvent('touchcancel', { bubbles: true }))
      Object.assign(f, { x: t.clientX, y: t.clientY, t: e.timeStamp })
      // another view takes a moment to be drawn: not before the browser knows that this is no scrolling
      f.begin = requestAnimationFrame(() => begin(f))
    } else {
      const ms = Math.max(1, e.timeStamp - f.t)
      f.speed = 0.6 * f.speed + (0.4 * -f.dir * (dx - f.dx)) / ms
      Object.assign(f, { dx, dy, t: e.timeStamp })
      draw(f)
    }
    if (e.cancelable) e.preventDefault()
    e.stopImmediatePropagation()
  }
  const lifted = (e: TouchEvent) => {
    const f = finger
    // not the one sent above
    if (!f || !e.isTrusted || ![...e.changedTouches].some((t) => t.identifier === f.id)) return
    finger = undefined
    if (!f.on) return
    if (e.cancelable) e.preventDefault()
    e.stopImmediatePropagation()
    const speed = e.timeStamp - f.t < 80 ? f.speed : 0
    end(f, e.type === 'touchend' && (speed > FLICK || (part(f) > ENOUGH && speed > -FLICK / 2)), speed)
  }

  let pointer = 0
  addEventListener('pointerdown', (e) => void (e.isPrimary && (pointer = e.pointerId)), on)
  addEventListener('touchstart', (e) => {
    if (finger?.on) return
    finger = undefined
    its?.abort()
    const t = e.touches[0], target = e.target as Element, dir = t.clientX <= EDGE ? -1 : t.clientX >= innerWidth - EDGE ? 1 : 0
    if (e.touches.length > 1 || !dir || !free(target) || !nextStep(useUi.getState(), dir)) return
    finger = { id: t.identifier, target, dir, x: t.clientX, y: t.clientY, on: false, dx: 0, dy: 0, t: e.timeStamp, speed: 0, w: innerWidth }
    // a step can take away what the finger is on: it still hears of it, but the window does not
    its = new AbortController()
    const own = { passive: false, signal: its.signal }
    target.addEventListener('touchmove', look as EventListener, own)
    for (const type of ['touchend', 'touchcancel'] as const)
      target.addEventListener(type, lifted as EventListener, own)
  }, { ...on, passive: true })
  addEventListener('touchmove', look, early)
  addEventListener('touchend', lifted, early)
  addEventListener('touchcancel', lifted, early)
  // the same as pointer events, which come first
  for (const type of ['pointermove', 'pointerup'] as const)
    addEventListener(type, (e) => {
      if (finger && e.pointerId === pointer && e.pointerType === 'touch' && (finger.on || type === 'pointermove')) e.stopImmediatePropagation()
    }, on)
  return () => {
    over.abort()
    its?.abort()
    hurry?.()
  }
}
