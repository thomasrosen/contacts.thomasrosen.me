import type { Photo } from './photos'

/** Where in the picture something is, in pixels. */
type Box = { x: number; y: number; w: number; h: number }
/** What is on every picture at the same place: bars around it are cut off, the rest is covered up. */
export type Fixed = { box: Box; holes?: { mask: Uint8Array; w: number; h: number } }

/** Fewer pictures can look alike by chance. */
const FEWEST = 4
/** So many are enough to see it. */
const LOOKED_AT = 24
const WIDTH = 480
/** Colours this close are the same one, out of 255. */
const CLOSE = 12
/** How much brighter or darker the next but one pixel has to be to make an edge. */
const EDGE = 24

const grow = (mask: Uint8Array, w: number, h: number, by: number, to: 0 | 1 = 1) => {
  const from = mask.slice(), out = mask
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (from[y * w + x] !== to) continue
    for (let v = Math.max(0, y - by); v <= Math.min(h - 1, y + by); v++) for (let u = Math.max(0, x - by); u <= Math.min(w - 1, x + by); u++) out[v * w + u] = to
  }
  return out
}

/** What hangs together in a mask, piece by piece. */
function pieces(mask: Uint8Array, w: number, h: number) {
  const seen = new Uint8Array(w * h), found: number[][] = []
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue
    const piece = [start]
    seen[start] = 1
    for (const p of piece) {
      const x = p % w
      for (const q of [x > 0 ? p - 1 : p, x < w - 1 ? p + 1 : p, p - w, p + w]) if (q >= 0 && q < w * h && mask[q] && !seen[q]) {
        seen[q] = 1
        piece.push(q)
      }
    }
    found.push(piece)
  }
  return found
}

/**
 * The parts that are the same on nearly all pictures and have edges: bars and buttons of a
 * program, a logo, the bonnet of a car. A white wall is the same everywhere too, but has none.
 * Where the scene shines through, only the edges stay the same. Only what is near the border
 * counts: a vase somebody walks around stays in the middle of all pictures as well.
 */
export function fixedParts(pictures: Uint8ClampedArray[], w: number, h: number) {
  const n = pictures.length, same = new Uint8Array(w * h), edges = new Uint8Array(w * h)
  const values = new Uint8Array(n), steps = new Int16Array(n), light = pictures.map((a) => Int16Array.from({ length: w * h }, (_, p) => (a[p * 4] + 2 * a[p * 4 + 1] + a[p * 4 + 2]) >> 2))
  const step = (p: number, by: number) => {
    for (let i = 0; i < n; i++) steps[i] = light[i][p + by] - light[i][p - by]
    steps.sort()
    // the same way on nearly all of them
    return Math.max(steps[Math.floor(0.15 * n)], -steps[Math.ceil(0.85 * n) - 1])
  }
  for (let p = 0; p < w * h; p++) {
    const alike = new Uint8Array(n).fill(1)
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) values[i] = pictures[i][p * 4 + c]
      const usual = values.sort()[n >> 1]
      for (let i = 0; i < n; i++) if (Math.abs(pictures[i][p * 4 + c] - usual) > CLOSE) alike[i] = 0
    }
    if (alike.reduce((sum, a) => sum + a, 0) >= 0.85 * n) same[p] = 1
    const x = p % w, y = (p / w) | 0
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && Math.max(step(p, 1), step(p, w)) > EDGE) edges[p] = 1
  }
  const joined = grow(grow(same.map((v, p) => v | edges[p]), w, h, 3), w, h, 3, 0), parts = new Uint8Array(w * h)
  for (const piece of pieces(joined, w, h)) {
    const sharp = piece.reduce((sum, p) => sum + edges[p], 0)
    if (sharp < 12 || sharp < 0.004 * piece.length) continue
    let left = w, right = 0, top = h, bottom = 0
    for (const p of piece) {
      const x = p % w, y = (p / w) | 0
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    if (Math.min(left, top, w - 1 - right, h - 1 - bottom) > 0.05 * h) continue
    // what is written in a box can change, the box does not
    const box = (right - left + 1) * (bottom - top + 1), whole = piece.length >= 0.5 * box && box <= 0.3 * w * h
    if (whole) for (let y = top; y <= bottom; y++) parts.fill(1, y * w + left, y * w + right + 1)
    else for (const p of piece) parts[p] = 1
  }
  for (const gap of pieces(parts.map((p) => 1 - p), w, h)) if (gap.length < 0.01 * w * h) for (const p of gap) parts[p] = 1
  return parts
}

/** Looks for them in the pictures of one size, if there are enough. */
export async function findFixed(photos: Photo[]): Promise<{ w: number; h: number; fixed: Fixed } | undefined> {
  const sizes = new Map<string, Photo[]>()
  for (const p of photos) sizes.set(`${p.w} ${p.h}`, [...(sizes.get(`${p.w} ${p.h}`) ?? []), p])
  const [most] = [...sizes.values()].toSorted((a, b) => b.length - a.length)
  if (!most || most.length < FEWEST) return
  const [{ w: fullW, h: fullH }] = most, w = Math.min(WIDTH, fullW), h = Math.round((w * fullH) / fullW), every = Math.max(1, most.length / LOOKED_AT)
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true, alpha: false })!, pictures: Uint8ClampedArray[] = []
  for (let i = 0; Math.floor(i) < most.length; i += every) {
    const bitmap = await createImageBitmap(most[Math.floor(i)].file, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    pictures.push(ctx.getImageData(0, 0, w, h).data)
  }
  const parts = fixedParts(pictures, w, h), share = parts.reduce((sum, p) => sum + p, 0) / parts.length
  // a camera that never moved: then everything is the same
  if (share < 0.0005 || share > 0.6) return

  const full = (from: number, step: number, count: number) => {
    let filled = 0
    for (let i = 0; i < count; i++) filled += parts[from + i * step]
    return filled >= 0.9 * count
  }
  let top = 0, bottom = h, left = 0, right = w
  while (top < h / 2 && full(top * w, 1, w)) top++
  while (bottom > h / 2 && full((bottom - 1) * w, 1, w)) bottom--
  while (left < w / 2 && full(top * w + left, w, bottom - top)) left++
  while (right > w / 2 && full(top * w + right - 1, w, bottom - top)) right--
  // half a pixel here are several in the photo
  if (top) top++
  if (bottom < h) bottom--
  if (left) left++
  if (right < w) right--
  const mw = right - left, mh = bottom - top, mask = new Uint8Array(mw * mh), scale = fullW / w
  for (let y = 0; y < mh; y++) mask.set(parts.subarray((y + top) * w + left, (y + top) * w + right), y * mw)
  const box = { x: Math.round(left * scale), y: Math.round(top * scale), w: Math.round(mw * scale), h: Math.round(mh * scale) }
  return { w: fullW, h: fullH, fixed: { box, holes: mask.includes(1) ? { mask: grow(mask, mw, mh, 2), w: mw, h: mh } : undefined } }
}

/** The picture without its fixed parts. Holes get the colours around them: nothing in them can be mistaken for the scene. */
export async function without({ box, holes }: Fixed, file: Blob) {
  const bitmap = await createImageBitmap(file, box.x, box.y, box.w, box.h), canvas = new OffscreenCanvas(box.w, box.h), ctx = canvas.getContext('2d', { alpha: false })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  if (holes) {
    const { mask, w, h } = holes, small = new OffscreenCanvas(w, h), s = small.getContext('2d', { willReadFrequently: true })!
    s.drawImage(canvas, 0, 0, w, h)
    const picture = s.getImageData(0, 0, w, h)
    fill(picture.data, mask, w, h)
    for (let p = 0; p < w * h; p++) picture.data[p * 4 + 3] = mask[p] * 255
    s.putImageData(picture, 0, 0)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(small, 0, 0, box.w, box.h)
  }
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
}

/** Ever coarser pictures of what is known, until nothing is missing. */
function fill(data: Uint8ClampedArray, mask: Uint8Array, w: number, h: number) {
  type Level = { w: number; h: number; sums: Float32Array }
  const first: Level = { w, h, sums: new Float32Array(w * h * 4) }, levels = [first]
  for (let p = 0; p < w * h; p++) if (!mask[p]) first.sums.set([data[p * 4], data[p * 4 + 1], data[p * 4 + 2], 1], p * 4)
  for (let from = first; from.w > 1 || from.h > 1; from = levels[levels.length - 1]) {
    const to: Level = { w: (from.w + 1) >> 1, h: (from.h + 1) >> 1, sums: new Float32Array(((from.w + 1) >> 1) * ((from.h + 1) >> 1) * 4) }
    for (let y = 0; y < from.h; y++) for (let x = 0; x < from.w; x++) for (let c = 0; c < 4; c++) to.sums[((y >> 1) * to.w + (x >> 1)) * 4 + c] += from.sums[(y * from.w + x) * 4 + c]
    levels.push(to)
  }
  for (let p = 0; p < w * h; p++) {
    if (!mask[p]) continue
    const x = p % w, y = (p / w) | 0, level = levels.findIndex((l, i) => l.sums[((y >> i) * l.w + (x >> i)) * 4 + 3] > 0)
    if (level < 0) continue
    // between the middles of the four coarse pixels around it, so that no steps are seen
    const l = levels[level], u = (x + 0.5) / 2 ** level - 0.5, v = (y + 0.5) / 2 ** level - 0.5
    const sum = [0, 0, 0, 0]
    for (const [i, a] of [[Math.floor(u), 1 - (u - Math.floor(u))], [Math.floor(u) + 1, u - Math.floor(u)]]) for (const [j, b] of [[Math.floor(v), 1 - (v - Math.floor(v))], [Math.floor(v) + 1, v - Math.floor(v)]]) {
      if (i < 0 || j < 0 || i >= l.w || j >= l.h) continue
      const at = (j * l.w + i) * 4, known = l.sums[at + 3]
      if (known) for (let c = 0; c < 4; c++) sum[c] += ((l.sums[at + c] / known) * a * b)
    }
    for (let c = 0; c < 3; c++) data[p * 4 + c] = sum[3] ? sum[c] / sum[3] : 128
  }
}
