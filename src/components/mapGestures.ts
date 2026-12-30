import type { Map as MLMap } from 'maplibre-gl'
import type { Desktop } from '@/desktop/bridge'

/*
 * What a trackpad does on the big map: scrolling with two fingers zooms, like a mouse wheel, and so does a pinch. Turning
 * them turns the map around the pointer, with Alt they turn and tilt it. A drag moves it, and a mouse wheel is MapLibre's.
 *
 * Browsers tell differently of a trackpad: Safari has events of its own for a pinch and for turning. All others send a
 * wheel with Ctrl for a pinch and nothing at all for turning; in the app for the Mac its window tells of it instead
 * (`onRotate`, src/desktop). Fingers on a screen are MapLibre's own thing.
 */

type GestureEvent = UIEvent & { scale: number; /** degrees since it began, clockwise */ rotation: number; clientX: number; clientY: number }
type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'> & { wheelDeltaY?: number }

/** What one notch of a mouse wheel is on a Mac, or a part of it. */
const MAC_NOTCH = 4.000244140625
/** A real mouse wheel, which goes in notches. Browsers do not say so. */
export function isMouseWheel(e: Wheel) {
  // asked for first: Firefox only then says that it counts in lines
  if (e.deltaMode) return true
  const { deltaX, deltaY, wheelDeltaY = 0 } = e
  const by = deltaY || deltaX
  if (by % MAC_NOTCH === 0) return by !== 0
  // elsewhere a notch is 120, however many pixels are made of it; of a trackpad it is always 3 for each pixel
  return !deltaX && wheelDeltaY !== 0 && wheelDeltaY % 120 === 0 && Math.abs(wheelDeltaY + 3 * deltaY) > 1
}

/** So many degrees the fingers turn before the map does: a pinch is never quite straight. */
const SLACK = 4
/** How far two fingers with Alt turn and tilt, in degrees for each px. */
const TURN = 0.4, TILT = 0.3
/** How far a pinch, and scrolling with two fingers, zoom for each px. */
const PINCH = 0.01 / Math.LN2, ZOOM = 0.005 / Math.LN2
/** So long after the last movement it is over, in ms. */
const OVER = 160

/** Whether a movement of the map (`moveend`) is one of many in a gesture, with more to come. */
export const goesOn = (e: object) => 'goesOn' in e

export function mapGestures(map: MLMap, el: HTMLElement, desktop?: Desktop) {
  const canvas = map.getCanvas()
  /** what came since the last frame */
  let sum = { zoom: 0, turn: 0, tilt: 0 }, at = { x: 0, y: 0 }
  /** turned around the middle, as with Alt and a drag */
  let orbits = false
  let frame = 0, over: ReturnType<typeof setTimeout> | undefined

  const draw = () => {
    frame = 0
    const { zoom, turn, tilt } = sum
    sum = { zoom: 0, turn: 0, tilt: 0 }
    const data = { goesOn: true }
    // what is below the pointer stays there; for a pointer in the sky it is the middle
    const under = map.unproject([at.x, at.y]), there = map.project(under), middle = map.getCenter()
    const holds = !orbits && Math.hypot(there.x - at.x, there.y - at.y) < 2
    const anchor = holds ? under : middle, spot = holds ? at : map.project(middle)
    if (turn || tilt) map.jumpTo({ bearing: map.getBearing() + turn, pitch: Math.min(map.getMaxPitch(), Math.max(map.getMinPitch(), map.getPitch() + tilt)) }, data)
    if (holds || zoom) map.jumpTo(map.calculateAnchoredCameraOptions({ anchorLocation: anchor, anchorScreenPoint: [spot.x, spot.y], zoom: Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), map.getZoom() + zoom)) }), data)
  }
  const end = () => {
    clearTimeout(over)
    over = undefined
    if (frame) (cancelAnimationFrame(frame), draw())
    // for what waits for the end of a movement; where the map already goes elsewhere, that one ends it
    if (!map.isMoving()) map.jumpTo({})
  }
  const move = (by: Partial<typeof sum>, x: number, y: number) => {
    const box = canvas.getBoundingClientRect()
    at = { x: x - box.left, y: y - box.top }
    for (const [k, n] of Object.entries(by)) sum[k as keyof typeof sum] += n
    frame ||= requestAnimationFrame(draw)
    clearTimeout(over)
    over = setTimeout(end, OVER)
  }

  // ---- turning two fingers
  let turned = 0, turns = false
  /** `by`: degrees, clockwise */
  const turn = (by: number) => {
    turned += by
    if (turns) return -by
    turns = Math.abs(turned) > SLACK
    return 0
  }
  const turnEnd = () => {
    const was = turns
    turned = 0
    turns = false
    if (over) end()
    // almost north is north
    if (was) map.snapToNorth({ duration: 300 })
  }

  const wheel = (e: WheelEvent) => {
    // the wheel of a mouse, and ⌘ with anything, zoom as MapLibre does it; what began on a trackpad goes on there.
    // With Shift a Mac says of a wheel that it went sideways, which MapLibre leaves alone
    if ((!over && isMouseWheel(e) && !(e.shiftKey && !e.deltaY)) || e.metaKey) return
    e.preventDefault()
    e.stopPropagation()
    const { deltaX: x, deltaY: y, clientX, clientY } = e
    // letting go of Alt does not make it zoom while the map still glides
    orbits = !e.ctrlKey && (e.altKey || (orbits && !!over && !e.shiftKey))
    if (e.ctrlKey) move({ zoom: -y * PINCH }, clientX, clientY)
    else if (orbits) move({ turn: -x * TURN, tilt: y * TILT }, clientX, clientY)
    else move({ zoom: -(e.shiftKey && Math.abs(x) > 2 * Math.abs(y) ? x : y) * ZOOM }, clientX, clientY)
  }

  // ---- Safari; for fingers on a screen it sends these too
  let touching = false, scale = 1, rotation = 0
  const touch = (e: TouchEvent) => (touching = e.touches.length > 0)
  const gesture = (e: Event) => {
    e.preventDefault()
    if (touching) return
    orbits = false
    const g = e as GestureEvent
    if (g.type === 'gestureend') return turnEnd()
    if (g.type === 'gesturechange') move({ zoom: Math.log2(g.scale / scale), turn: turn(g.rotation - rotation) }, g.clientX, g.clientY)
    scale = g.scale || 1
    rotation = g.rotation || 0
  }

  // ---- the app for the Mac: counter-clockwise, 0 is the end
  let pointer = { x: 0, y: 0 }
  const point = (e: PointerEvent) => (pointer = { x: e.clientX, y: e.clientY })
  const offRotate = desktop?.onRotate?.((degrees) => {
    if (!degrees) return turnEnd()
    orbits = false
    if (el.matches(':hover')) move({ turn: turn(-degrees) }, pointer.x, pointer.y)
  })

  const ac = new AbortController(), { signal } = ac
  for (const t of ['touchstart', 'touchend', 'touchcancel'] as const) el.addEventListener(t, touch, { passive: true, signal })
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(t, gesture, { signal })
  el.addEventListener('wheel', wheel, { passive: false, capture: true, signal })
  el.addEventListener('pointermove', point, { capture: true, signal })
  return () => {
    ac.abort()
    offRotate?.()
    clearTimeout(over)
    cancelAnimationFrame(frame)
  }
}
