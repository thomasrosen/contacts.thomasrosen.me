import { baseOf, LOCALES } from '../i18n/locale'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { align, type Drawn, type Pixels } from './sheetAlign'
import { mapArea } from './sheetCut'
import { apply, boxOf, possible, type Matrix, type XY } from './sheetFit'
import { matchNames, type Label, type Match, type Named } from './sheetMatch'

/* The slow part of finding out where a picture of a map belongs, beside the page (sheetFind.ts asks for it). */

export type RawTile = { z: number; x: number; y: number; data: Uint8Array }
export type SheetJob =
  | { want: 'match'; tiles: RawTile[]; lines: Label[]; w: number; h: number }
  | { want: 'align'; tiles: RawTile[]; picture: ImageBitmap; /** pixels of the picture → world */ starts: Matrix[]; names: XY[] }
  | { want: 'cut'; picture: ImageBitmap; matrix: Matrix; /** spots that are on the map */ names: XY[] }
export type SheetAnswer = { match?: Match; aligned?: { matrix: Matrix; area: XY[]; before: number; after: number }; /** corners of the map in the picture */ area?: XY[]; error?: string }

const read = (t: RawTile) => new VectorTile(new PbfReader(t.data)).layers

/** Everything with a name in the tiles, where it is. */
function namesIn(tiles: RawTile[]): Named[] {
  const out: Named[] = []
  for (const t of tiles) {
    const layers = read(t), n = 2 ** t.z
    for (const layer of ['place', 'mountain_peak', 'water_name', 'park', 'poi', 'transportation_name']) {
      const l = layers[layer]
      /** a street is there in pieces */
      const streets = new Map<string, number[]>()
      for (let i = 0; i < (l?.length ?? 0); i++) {
        const f = l.feature(i), names = [...new Set([f.properties.name, ...LOCALES.map((l) => f.properties[`name:${baseOf(l)}`])])].filter((s): s is string => typeof s === 'string' && !!s)
        if (!names.length || (layer === 'poi' && f.properties.class === 'bus')) continue
        const points = f.loadGeometry().flat(), xs = points.map((p) => p.x), ys = points.map((p) => p.y)
        let box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
        if (layer === 'transportation_name') {
          const known = streets.get(names[0])
          if (known) box = [Math.min(box[0], known[0]), Math.min(box[1], known[1]), Math.max(box[2], known[2]), Math.max(box[3], known[3])]
          streets.set(names[0], box)
          continue
        }
        const at: XY = [(t.x + (box[0] + box[2]) / 2 / l.extent) / n, (t.y + (box[1] + box[3]) / 2 / l.extent) / n]
        for (const name of names) out.push({ name, at })
      }
      // of a long one nobody knows where its name is written
      for (const [name, b] of streets) if (Math.hypot(b[2] - b[0], b[3] - b[1]) < l.extent * 0.3) out.push({ name, at: [(t.x + (b[0] + b[2]) / 2 / l.extent) / n, (t.y + (b[1] + b[3]) / 2 / l.extent) / n] })
    }
  }
  return out
}

/** The real map as a drawing with one layer for each kind of thing, `box` in the world. */
function draw(tiles: RawTile[], [x0, y0, x1, y1]: number[], most: number): Drawn {
  const k = most / Math.max(x1 - x0, y1 - y0), w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k)
  const sheets = [0, 1].map(() => {
    const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    return ctx
  })
  // forest, water, towns · big roads, small roads, houses
  const forest = [0, '#f00'], water = [0, '#0f0'], town = [0, '#00f'], big = [1, '#f00'], small = [1, '#0f0'], house = [1, '#00f']
  const TOWN = ['residential', 'commercial', 'retail', 'industrial', 'suburb', 'neighbourhood', 'quarter']
  for (const t of tiles) {
    const layers = read(t), n = 2 ** t.z
    const each = (name: string, kind: (p: Record<string, unknown>) => unknown[] | undefined) => {
      const l = layers[name]
      for (let i = 0; i < (l?.length ?? 0); i++) {
        const f = l.feature(i), as = kind(f.properties)
        if (!as) continue
        const ctx = sheets[as[0] as number], s = k / n / l.extent, left = (t.x / n - x0) * k, top = (t.y / n - y0) * k
        ctx.save()
        // what reaches over the edge is in the next tile too
        ctx.beginPath()
        ctx.rect(left, top, k / n, k / n)
        ctx.clip()
        ctx.beginPath()
        for (const line of f.loadGeometry()) line.forEach((p, j) => ctx[j ? 'lineTo' : 'moveTo'](left + p.x * s, top + p.y * s))
        ctx.fillStyle = ctx.strokeStyle = as[1] as string
        ctx.lineWidth = Math.max(1, most / 500)
        if (f.type === 3) ctx.fill('evenodd')
        else if (f.type === 2) ctx.stroke()
        ctx.restore()
      }
    }
    each('landcover', (p) => (p.class === 'wood' ? forest : undefined))
    each('water', () => water)
    each('waterway', () => water)
    each('landuse', (p) => (TOWN.includes(p.class as string) ? town : undefined))
    each('building', () => house)
    each('transportation', (p) => (p.brunnel === 'tunnel' ? undefined : ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'rail'].includes(p.class as string) ? big : ['minor', 'service', 'track', 'path'].includes(p.class as string) ? small : undefined))
  }
  const layers = sheets.flatMap((ctx) => {
    const { data } = ctx.getImageData(0, 0, w, h)
    return [0, 1, 2].map((c) => Float32Array.from({ length: w * h }, (_, i) => data[i * 4 + c] / 255))
  })
  return { w, h, layers, toPixel: [k, 0, -x0 * k, 0, k, -y0 * k, 0, 0, 1] }
}

/** The picture is looked at this big, the drawing is a little finer. */
const LOOK = 900
/** So much of the colours has to be explained, and so much more than before, for the picture to be moved. */
const EXPLAINS = 0.06

/** The picture as it is looked at, and how much smaller that is. */
function small(picture: ImageBitmap): { pixels: Pixels; k: number } {
  const k = Math.min(1, LOOK / Math.max(picture.width, picture.height)), w = Math.round(picture.width * k), h = Math.round(picture.height * k)
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, w, h)
  picture.close()
  return { pixels: { w, h, data: ctx.getImageData(0, 0, w, h).data }, k }
}
/** The same way for the smaller picture. */
const shrunk = ([a, b, c, d, e, f, g, i, j]: Matrix, k: number): Matrix => [a / k, b / k, c, d / k, e / k, f, g / k, i / k, j]

function run(job: SheetJob): SheetAnswer {
  if (job.want === 'match') {
    const { tiles, lines, w, h } = job, n = tiles[0] ? 2 ** tiles[0].z : 1
    return { match: matchNames(lines, namesIn(tiles), tiles.length / n ** 2, w, h) }
  }
  const { names } = job, { pixels, k } = small(job.picture), { w, h } = pixels
  if (job.want === 'cut') return { area: mapArea(pixels, shrunk(job.matrix, k), names.map(([x, y]): XY => [x * k, y * k])).map(([x, y]): XY => [x / k, y / k]) }
  const { tiles } = job, starts = job.starts.map((m) => shrunk(m, k))
  const near = names.map(([x, y]): XY => [x * k, y * k])
  const around = (more: number) => {
    const [x0, y0, x1, y1] = boxOf(near, more)
    return [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)]
  }
  const cornersOf = ([x0, y0, x1, y1]: number[]): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  const inside = around(0.05), wide = around(0.22)
  const drawn = draw(tiles, boxOf(starts.flatMap((m) => cornersOf(wide).map((p) => apply(m, p))), 0.1), LOOK * 1.3)
  // a few names can be wrong in many ways: whatever start the colours like best
  let found = { matrix: starts[0], before: 0, after: 0 }
  const better = (from: Matrix, part: number[]) => {
    const one = align(pixels, drawn, from, part)
    if (one.after > found.after && possible(one.matrix, w, h)) found = one
  }
  for (const m of starts) better(m, inside)
  // with more of the map around them it is held better; what else is on the board (a title, a legend) must not pull it away, so only the start is taken from there
  if (found.after) {
    const area = boxOf(mapArea(pixels, found.matrix, near), 0)
    const part = [Math.max(area[0], wide[0]), Math.max(area[1], wide[1]), Math.min(area[2], wide[2]), Math.min(area[3], wide[3])]
    better(align(pixels, drawn, found.matrix, part).matrix, inside)
  }
  const good = found.after > EXPLAINS
  const now = good ? found.matrix : starts[0]
  const area = mapArea(pixels, now, near).map(([x, y]): XY => [x / k, y / k])
  const [A, B, C, D, E, F, G, I, J] = now
  return { aligned: { matrix: [A * k, B * k, C, D * k, E * k, F, G * k, I * k, J], area, before: found.before, after: found.after } }
}

self.onmessage = ({ data }: MessageEvent<SheetJob>) => {
  let answer: SheetAnswer
  try {
    answer = run(data)
  } catch (err) {
    answer = { error: String(err) }
  }
  self.postMessage(answer)
}
