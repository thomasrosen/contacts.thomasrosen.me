import { drawStraight, free, straight } from '@/model/sheetDraw'
import { edge, type XY } from '@/model/sheetFit'
import type { Laid } from '@/model/sheetLaid'
import { SMALL, srcOf, withPicture } from './sheetPicture'

/*
 * A picture of a map as a big paper map that was folded for a long time and lies open now: its
 * parts still lean a little to and fro, so the edge goes up and down with them, the folds are worn
 * where they cross. Drawn once as a picture (JourneySheet.tsx).
 */

const LONG = 1800
/** Of the longer side: the white edge of the paper, room around for its shadow, how far a fold still stands up. */
const EDGE = 0.014, AIR = 0.03, LEAN = 0.0055

/** The size of it in parts of its longer side, and where the map is on it (0 to 1). */
export function openedSize(l: Laid) {
  const s = straight(l.fit), k = 1 / Math.max(s.w, s.h), w = s.w * k, h = s.h * k, W = w + 2 * (EDGE + AIR), H = h + 2 * (EDGE + AIR), rim = EDGE + AIR
  return { w, h, W, H, map: { left: rim / W, top: rim / H, width: w / W, height: h / H } }
}
/** How it is folded: parts higher than wide, an even number of them side by side. */
export function foldsOf(w: number, h: number) {
  const rows = h > w * 1.05 ? 3 : 2
  return { rows, cols: Math.min(8, Math.max(2, 2 * Math.round(((w / h) * rows * 1.45) / 2))) }
}
/** Where a point of the flat paper (0 to 1) is moved to, in parts of the longer side. */
export function lean([x, y]: XY, { rows, cols }: { rows: number; cols: number }): XY {
  const up = (t: number) => 1 - Math.abs((((t % 2) + 2) % 2) - 1) - 0.5
  return [up(y * rows) * LEAN * 0.7, up(x * cols) * LEAN]
}

const KEEP = 12
const drawn = new Map<string, { src?: string; coming: Promise<string | undefined> }>()
export const knownOpened = (l: Laid) => drawn.get(l.key)?.src
export function openedSrc(l: Laid): Promise<string | undefined> {
  const had = drawn.get(l.key)
  if (had) return had.coming
  const xs = edge(l.fit.area).map((p) => p[0]), ys = edge(l.fit.area).map((p) => p[1]), { w = 1, h = 1 } = l.m, long = Math.max(w, h) || 1
  // most pictures are big enough small; not when the map is only a part of it
  const sharp = (SMALL * Math.max(((Math.max(...xs) - Math.min(...xs)) / 100) * (w || 1), ((Math.max(...ys) - Math.min(...ys)) / 100) * (h || 1))) / long > 1100
  const one: { src?: string; coming: Promise<string | undefined> } = {
    coming: withPicture(l.m, sharp ? 'small' : 'whole', (levels) => drawStraight(levels, l.fit, LONG))
      .then(async (map) => {
        if (!map) return undefined
        const paper = drawOpened(map, l)
        free(map)
        return (one.src = await srcOf(paper))
      })
      .catch(() => undefined)
      .then((src) => (src || drawn.delete(l.key), src)),
  }
  drawn.set(l.key, one)
  for (const [key, old] of drawn) {
    if (drawn.size <= KEEP) break
    drawn.delete(key)
    // whoever shows it has it already
    if (old.src) setTimeout(URL.revokeObjectURL, 10_000, old.src)
  }
  return one.coming
}

function drawOpened(map: OffscreenCanvas, l: Laid) {
  const size = openedSize(l), folds = foldsOf(size.w, size.h), { rows, cols } = folds
  const canvas = new OffscreenCanvas(Math.round(size.W * LONG), Math.round(size.H * LONG)), ctx = canvas.getContext('2d')!
  const w = (size.w + 2 * EDGE) * LONG, h = (size.h + 2 * EDGE) * LONG, air = AIR * LONG, rim = EDGE * LONG
  const at = (x: number, y: number): XY => {
    const [dx, dy] = lean([x, y], folds)
    return [air + x * w + dx * LONG, air + y * h + dy * LONG]
  }
  const path = (points: XY[]) => {
    ctx.beginPath()
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  }
  const c = (i: number, j: number) => at(i / cols, j / rows)
  const outline = [...Array.from({ length: cols + 1 }, (_, i) => c(i, 0)), ...Array.from({ length: rows }, (_, j) => c(cols, j + 1)), ...Array.from({ length: cols }, (_, i) => c(cols - 1 - i, rows)), ...Array.from({ length: rows - 1 }, (_, j) => c(0, rows - 1 - j))]
  // the paper and its shadow: a close one and a wide one
  for (const [blur, down, dark] of [[0.004, 0.0015, 0.35], [0.02, 0.009, 0.28]]) {
    ctx.shadowColor = `rgb(40 32 20 / ${dark})`
    ctx.shadowBlur = blur * LONG
    ctx.shadowOffsetY = down * LONG
    ctx.fillStyle = '#fbf8f0'
    path(outline)
    ctx.fill()
  }
  ctx.shadowColor = 'transparent'
  ctx.imageSmoothingQuality = 'high'

  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = c(i, j), b = c(i + 1, j), d = c(i, j + 1), e = c(i + 1, j + 1), over = 0.6
      ctx.save()
      path([[a[0] - over, a[1] - over], [b[0] + over, b[1] - over], [e[0] + over, e[1] + over], [d[0] - over, d[1] + over]])
      ctx.clip()
      ctx.save()
      // this part of the paper with the map on it, leaning
      ctx.transform((b[0] - a[0]) / (w / cols), (b[1] - a[1]) / (w / cols), (d[0] - a[0]) / (h / rows), (d[1] - a[1]) / (h / rows), a[0], a[1])
      ctx.drawImage(map, rim - (i * w) / cols, rim - (j * h) / rows)
      ctx.restore()
      // towards the light or away from it
      const away = (i + j) % 2 === 1, light = ctx.createLinearGradient(a[0], 0, b[0], 0)
      if (away) [[0, 0.17], [0.35, 0.09], [1, 0.045]].forEach(([t, v]) => light.addColorStop(t, `rgb(50 38 20 / ${v})`))
      else [[0, 0.2], [0.5, 0.07], [1, 0]].forEach(([t, v]) => light.addColorStop(t, `rgb(255 252 240 / ${v})`))
      ctx.fillStyle = light
      ctx.fillRect(a[0] - 20, a[1] - 20, w / cols + 40, h / rows + 40)
      const lies = ctx.createLinearGradient(0, a[1], 0, d[1])
      lies.addColorStop(0, `rgb(50 38 20 / ${j ? 0.1 : 0})`)
      lies.addColorStop(0.16, 'rgb(50 38 20 / 0)')
      lies.addColorStop(0.86, 'rgb(255 252 240 / 0)')
      lies.addColorStop(1, `rgb(255 252 240 / ${j < rows - 1 ? 0.18 : 0})`)
      ctx.fillStyle = lies
      ctx.fillRect(a[0] - 20, a[1] - 20, w / cols + 40, h / rows + 40)
      ctx.restore()
    }

  // the folds: a dark and a light line, and here and there the colour has come off
  const chance = dice(l.m.id), px = LONG / 1800
  const fold = (from: XY, to: XY, side: XY) => {
    const along = (t: number, off = 0): XY => [from[0] + (to[0] - from[0]) * t + side[0] * off, from[1] + (to[1] - from[1]) * t + side[1] * off]
    const line = (a: XY, b: XY, width: number, color: string) => {
      ctx.lineWidth = width * px
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(...a)
      ctx.lineTo(...b)
      ctx.stroke()
    }
    ctx.lineCap = 'round'
    line(along(0, -1.1 * px), along(1, -1.1 * px), 2, 'rgb(45 34 18 / 0.3)')
    line(along(0, 1.1 * px), along(1, 1.1 * px), 2, 'rgb(255 253 245 / 0.6)')
    for (let t = chance() * 0.05; t < 1; t += 0.012 + chance() * 0.06) {
      const near = 1 - Math.min(t, 1 - t) * 2, long = 0.004 + chance() * 0.016 * (0.4 + near)
      line(along(t, (chance() - 0.5) * 2 * px), along(Math.min(1, t + long), (chance() - 0.5) * 2 * px), 1 + chance() * (1 + 2 * near), `rgb(251 248 240 / ${0.35 + chance() * 0.5})`)
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 1; i < cols; i++) fold(c(i, j), c(i, j + 1), [1, 0])
  for (let i = 0; i < cols; i++) for (let j = 1; j < rows; j++) fold(c(i, j), c(i + 1, j), [0, 1])
  for (let j = 1; j < rows; j++)
    for (let i = 1; i < cols; i++) {
      const [x, y] = c(i, j)
      for (let n = 0; n < 26; n++) {
        const turn = chance() * 2 * Math.PI, far = chance() ** 2 * 15 * px, flat = chance() < 0.5
        ctx.fillStyle = `rgb(251 248 240 / ${0.4 + chance() * 0.5})`
        ctx.beginPath()
        ctx.ellipse(x + Math.cos(turn) * far * (flat ? 1 : 0.25), y + Math.sin(turn) * far * (flat ? 0.25 : 1), (1 + chance() * 3) * px, (0.8 + chance() * 1.8) * px, turn, 0, 7)
        ctx.fill()
      }
    }
  path(outline)
  ctx.closePath()
  ctx.lineWidth = 1.2 * px
  ctx.strokeStyle = 'rgb(60 45 20 / 0.22)'
  ctx.stroke()
  return canvas
}
/** Always the same numbers for the same map. */
function dice(id: string) {
  let n = 7
  for (let i = 0; i < id.length; i++) n = (Math.imul(n, 31) + id.charCodeAt(i)) >>> 0
  return () => {
    n = (n + 0x6d2b79f5) >>> 0
    let t = Math.imul(n ^ (n >>> 15), n | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
