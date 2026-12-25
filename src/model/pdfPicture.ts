import { openPdf } from './pdf'
import { small, type Box, type Picture } from './sheetDraw'

/*
 * A page of a PDF that a map is drawn from. It is made of lines and letters, so it is sharp at any
 * size: only the parts that are seen are drawn, each as finely as it is needed, and kept for a while.
 */

/** Longer side of the smallest size, and of a part; each size is twice as big as the one before. */
const PART = 1024
const SIZES = 5
export const LONGEST = PART * 2 ** (SIZES - 1)
/** Neighbours overlap by so many pixels: no gap shows between them. */
const OVER = 2
/** More parts than this for one tile: a size less will do. */
const MOST = 16

export async function pdfPicture(file: Blob, page: number): Promise<Picture> {
  const pdf = await openPdf(file), sheet = await pdf.getPage(Math.min(page, pdf.numPages))
  const one = sheet.getViewport({ scale: 1 }), long = Math.max(one.width, one.height)
  const keep = small() ? 14 : 40, canvas = document.createElement('canvas')
  const parts = new Map<string, { uses: number; coming: Promise<ImageBitmap | null> }>()
  // one after the other, all on the same canvas
  let last: Promise<unknown> = Promise.resolve(), closed = false
  const render = (size: number, i: number, j: number) => {
    const next = last.then(async () => {
      if (closed) return null
      const scale = (PART * 2 ** size) / long
      canvas.width = Math.min(PART, Math.ceil(one.width * scale) - i * PART) + 2 * OVER
      canvas.height = Math.min(PART, Math.ceil(one.height * scale) - j * PART) + 2 * OVER
      await sheet.render({ canvas, viewport: sheet.getViewport({ scale, offsetX: OVER - i * PART, offsetY: OVER - j * PART }), background: '#ffffff' }).promise
      return createImageBitmap(canvas)
    })
    last = next.catch(() => {})
    return next
  }
  const part = (key: string, size: number, i: number, j: number) => {
    const had = parts.get(key) ?? { uses: 0, coming: render(size, i, j) }
    // used again: last in line
    parts.delete(key)
    parts.set(key, had)
    // asked for again next time
    had.coming.catch(() => parts.delete(key))
    return had
  }
  const tidy = () => {
    for (const [key, p] of parts) {
      if (parts.size <= keep) return
      if (p.uses) continue
      parts.delete(key)
      void p.coming.then((b) => b?.close(), () => {})
    }
  }
  const within = ([l, t, r, b]: Box, size: number) => {
    const scale = (PART * 2 ** size) / long, w = one.width * scale, h = one.height * scale
    const cells = (from: number, to: number, all: number) => {
      const end = Math.ceil(all / PART) - 1, into = (v: number) => Math.min(end, Math.max(0, Math.floor(((v / 100) * all) / PART)))
      return Array.from({ length: into(to) - into(from) + 1 }, (_, i) => into(from) + i)
    }
    return { w, h, at: r > l && b > t ? cells(t, b, h).flatMap((j) => cells(l, r, w).map((i) => [i, j])) : [] }
  }
  const scale = LONGEST / long
  return {
    w: one.width * scale,
    h: one.height * scale,
    async use(dense, box, draw) {
      let size = Math.min(SIZES - 1, Math.max(0, Math.ceil(SIZES - 1 - Math.log2(dense) - 0.25)))
      while (size && within(box, size).at.length > MOST) size--
      const { w, h, at } = within(box, size), used = at.map(([i, j]) => ({ i, j, p: part(`${size}/${i}/${j}`, size, i, j) }))
      for (const { p } of used) p.uses++
      try {
        const all = await Promise.all(used.map(async ({ i, j, p }) => ({ b: await p.coming, x: i * PART - OVER, y: j * PART - OVER })))
        return draw({ w, h, parts: all.flatMap(({ b, x, y }) => (b ? [{ b, x, y }] : [])) })
      } finally {
        for (const { p } of used) p.uses--
        tidy()
      }
    },
    close() {
      closed = true
      for (const p of parts.values()) void p.coming.then((b) => b?.close(), () => {})
      parts.clear()
      void last.then(() => {
        canvas.width = canvas.height = 0
        return pdf.loadingTask.destroy()
      })
    },
  }
}

/** Its pages: width by height of each. */
export async function pdfPages(file: Blob): Promise<number[]> {
  const pdf = await openPdf(file)
  try {
    const out: number[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 })
      out.push(width / height)
    }
    return out
  } finally {
    void pdf.loadingTask.destroy()
  }
}
