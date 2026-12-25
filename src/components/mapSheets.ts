import type { Map as MLMap } from 'maplibre-gl'
import { animate } from 'motion'
import { straight } from '@/model/sheetDraw'
import { fromWorld, type XY } from '@/model/sheetFit'
import type { Laid } from '@/model/sheetLaid'
import { CLOSER, FOLDED, openSize, paper } from './foldedMap'
import { OPEN, straightSrc } from './sheetPicture'
import { sheetReady } from './sheetTiles'

/*
 * Pictures of maps on the big map lie there folded (foldedMap.ts). Unfolded, the frame grows until
 * it is where the map belongs, then the real one (sheetTiles.ts) takes over.
 */

/** Where it lies on the screen now: middle, size and turn. */
function placeOn(map: MLMap, l: Laid) {
  const { middle: [x, y], w, h, turn } = straight(l.fit), cos = Math.cos(turn) / 2, sin = Math.sin(turn) / 2
  const at = (p: XY) => map.project(fromWorld(p))
  const a = at([x - w * cos, y - w * sin]), b = at([x + w * cos, y + w * sin]), c = at([x + h * sin, y - h * cos]), d = at([x - h * sin, y + h * cos])
  const mid = at([x, y])
  return { x: mid.x, y: mid.y, w: Math.hypot(b.x - a.x, b.y - a.y), h: Math.hypot(d.x - c.x, d.y - c.y), turn: Math.atan2(b.y - a.y, b.x - a.x) }
}
const LONGEST_WAIT = 4000
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether it can be looked at as it is now: all of it in the free part of the map, and big enough. */
export function wellSeen(map: MLMap, l: Laid, room: { top: number; bottom: number; left: number; right: number }) {
  const { x, y, w, h } = placeOn(map, l), box = map.getContainer(), free = { w: box.clientWidth - room.left - room.right, h: box.clientHeight - room.top - room.bottom }
  return Math.max(w / free.w, h / free.h) > 0.6 && x - w / 2 >= room.left - 1 && x + w / 2 <= box.clientWidth - room.right + 1 && y - h / 2 >= room.top - 1 && y + h / 2 <= box.clientHeight - room.bottom + 1
}

/**
 * Lets a folded one grow to its place (`open`), or the other way round. It follows the map while
 * that moves. Resolves as soon as it is to be seen; `done` lets it go and takes it away in the end,
 * softly once the real one is drawn (`swap` shows that).
 */
export async function unfold(map: MLMap, l: Laid, open: boolean, from?: HTMLElement) {
  const src = calm() ? undefined : await straightSrc(l, OPEN)
  if (!src) return { done: async (swap?: () => void) => swap?.() }
  const el = document.createElement('div'), [img, folds] = paper(l, OPEN) as [HTMLImageElement, HTMLElement]
  el.className = 'map-unfold'
  el.append(img, folds)
  await img.decode().catch(() => {})
  const size = openSize(l), box = from?.getBoundingClientRect()
  // as it is under the finger, folded or already a little open
  const small = box?.width ? { w: box.width, h: box.height } : { w: size.w * FOLDED.w, h: size.h * FOLDED.h }
  const between = (a: number, b: number, t: number) => a * (b / a) ** t
  let t = open ? 0 : 1
  const draw = () => {
    const p = placeOn(map, l), w = between(small.w, p.w, t), h = between(small.h, p.h, t), closer = 1 + (CLOSER - 1) * (1 - t)
    const iw = between(size.w, p.w, t) * closer, ih = between(size.h, p.h, t) * closer, line = 2 * (1 - t)
    el.style.cssText = `width:${w}px;height:${h}px;border-width:${line}px;background-color:rgb(250 248 242/${1 - t});--shade:${(1 - t) * 0.35};transform:translate(${p.x - w / 2}px,${p.y - h / 2}px) rotate(${p.turn * t}rad)`
    img.style.cssText = `width:${iw}px;height:${ih}px`
    folds.style.opacity = String(1 - t)
  }
  draw()
  map.getContainer().append(el)
  map.on('move', draw)
  return {
    done: async (swap?: () => void) => {
      await animate(t, 1 - t, { duration: 0.65, ease: [0.4, 0, 0.1, 1], onUpdate: (v) => (t = v, draw()) })
      const since = performance.now()
      if (open) while (!sheetReady(map, l) && performance.now() - since < LONGEST_WAIT) await new Promise((r) => setTimeout(r, 60))
      swap?.()
      if (open) await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished.catch(() => {})
      map.off('move', draw)
      el.remove()
    },
  }
}
