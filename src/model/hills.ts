/*
 * Heights for the shading of the hills (Mapterhorn: open elevation data, no key). They come as
 * pictures of 512 pixels with a height in every pixel; the map needs far less for soft shades, so
 * a tile is kept as 256 × 256 heights in steps that fit its zoom, as differences between
 * neighbours, which pack well: 15–40 KB a tile.
 */

const HILLS = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'
export const HILL_URL = 'hills://{z}/{x}/{y}'
export const HILL_ZOOMS = { min: 4, max: 11 }

const SIZE = 256
/** nothing below matters: the sea is drawn over it */
const LOWEST = -50
/** height of one step in metres: a pixel is 5 km wide at zoom 4 and 50 m at zoom 11 */
const step = (z: number) => 2 ** (9 - z) * 0.5 + (z > 9 ? 0.125 : 0)

export const hillUrl = (z: number, x: number, y: number) => HILLS.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)

const canvas = (w: number) => {
  const ctx = new OffscreenCanvas(w, w).getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas')
  return ctx
}

/** The picture from the net → what is kept. */
export async function packHills(picture: ArrayBuffer, z: number): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([picture]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const w = bmp.width, by = w / SIZE
  const ctx = canvas(w)
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const px = ctx.getImageData(0, 0, w, w).data
  const heights = new Uint16Array(SIZE * SIZE), s = step(z)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let sum = 0
      for (let v = 0; v < by; v++) {
        for (let u = 0; u < by; u++) {
          const i = ((y * by + v) * w + x * by + u) * 4
          sum += px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768
        }
      }
      heights[y * SIZE + x] = Math.round((Math.max(LOWEST, sum / (by * by)) - LOWEST) / s)
    }
  }
  // every height as the difference to what its neighbours suggest; low and high bytes apart
  const out = new Uint8Array(SIZE * SIZE * 2)
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i++) {
      const left = x ? heights[i - 1] : 0, up = y ? heights[i - SIZE] : 0, corner = x && y ? heights[i - SIZE - 1] : 0
      const d = ((heights[i] - left - up + corner) << 16) >> 16
      const n = d < 0 ? -d * 2 - 1 : d * 2
      out[i] = n & 255
      out[SIZE * SIZE + i] = n >> 8
    }
  }
  return out
}

/** What is kept → heights in metres. */
function unpack(data: Uint8Array, z: number): Float32Array {
  const raw = new Uint16Array(SIZE * SIZE), out = new Float32Array(SIZE * SIZE), s = step(z)
  for (let y = 0, i = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++, i++) {
      const n = data[i] | (data[SIZE * SIZE + i] << 8)
      const left = x ? raw[i - 1] : 0, up = y ? raw[i - SIZE] : 0, corner = x && y ? raw[i - SIZE - 1] : 0
      raw[i] = (n & 1 ? -(n + 1) / 2 : n / 2) + left + up - corner
      out[i] = raw[i] * s + LOWEST
    }
  }
  return out
}

/** The part of a coarser tile that covers a finer one, `up` zoom levels below it. */
function part(h: Float32Array, up: number, x: number, y: number): Float32Array {
  const n = 2 ** up, ox = ((x % n) * SIZE) / n, oy = ((y % n) * SIZE) / n
  const out = new Float32Array(SIZE * SIZE)
  const at = (u: number, v: number) => h[Math.max(0, Math.min(SIZE - 1, v)) * SIZE + Math.max(0, Math.min(SIZE - 1, u))]
  for (let v = 0, i = 0; v < SIZE; v++) {
    const fy = oy + (v + 0.5) / n - 0.5, y0 = Math.floor(fy), ty = fy - y0
    for (let u = 0; u < SIZE; u++, i++) {
      const fx = ox + (u + 0.5) / n - 0.5, x0 = Math.floor(fx), tx = fx - x0
      out[i] = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
    }
  }
  return out
}

/** The picture MapLibre reads the heights from ("terrarium"). With `from` it is cut out of the coarser tile kept there. */
export function hillPicture(data: Uint8Array, z: number, x: number, y: number, from = z): Promise<ImageBitmap> {
  let h = unpack(data, from)
  if (from < z) h = part(h, z - from, x, y)
  const img = new ImageData(SIZE, SIZE)
  for (let i = 0; i < h.length; i++) {
    const v = Math.round((h[i] + 32768) * 256)
    img.data[i * 4] = v >> 16
    img.data[i * 4 + 1] = (v >> 8) & 255
    img.data[i * 4 + 2] = v & 255
    img.data[i * 4 + 3] = 255
  }
  return createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}
