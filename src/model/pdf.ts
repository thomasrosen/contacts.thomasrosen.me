import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { TextPart } from './media'

/*
 * PDFs, read and drawn on the device with pdf.js (only loaded when there is one).
 */

// the build for older Safaris too
let lib: Promise<typeof import('pdfjs-dist')> | null = null
export const pdfjs = () =>
  (lib ??= (import('pdfjs-dist/legacy/build/pdf.min.mjs') as unknown as Promise<typeof import('pdfjs-dist')>).then((p) => {
    p.GlobalWorkerOptions.workerSrc = workerUrl
    return p
  }))

export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  const { getDocument } = await pdfjs()
  return getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: '/pdf/wasm/', standardFontDataUrl: '/pdf/standard_fonts/', cMapUrl: '/pdf/cmaps/', cMapPacked: true, iccUrl: '/pdf/iccs/' }).promise
}

/** A page as picture, `size` px on its longer side. */
export async function drawPage(page: PDFPageProxy, size: number): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: size / Math.max(one.width, one.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport, background: '#ffffff' }).promise
  return canvas
}

/** For its small pictures. */
export async function firstPage(file: Blob): Promise<ImageBitmap> {
  const pdf = await openPdf(file)
  try {
    return await createImageBitmap(await drawPage(await pdf.getPage(1), 1600))
  } finally {
    void pdf.loadingTask.destroy()
  }
}

type Item = { str: string; hasEOL: boolean }
/** The words of a page as they are read, line by line. */
export async function pageText(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent()
  return (items as Item[])
    .map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : ''))
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

/** Fewer letters than this on a page: it is a picture of one. */
const SCANNED = 12

/**
 * Everything written in a PDF, one part per page; pages that are only a picture are read by
 * `read` (text recognition), line by line with their place.
 */
export async function readPdf(file: Blob, read?: (page: ImageBitmap) => Promise<{ text: string; at?: TextPart['at'] }[]>): Promise<{ pages: number; parts: TextPart[]; /** pages without text that nobody could read */ scanned: number }> {
  const pdf = await openPdf(file)
  const parts: TextPart[] = []
  let scanned = 0
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n), text = await pageText(page)
      if (text.replace(/\s/g, '').length >= SCANNED) parts.push({ text, page: n })
      else if (read) {
        const bitmap = await createImageBitmap(await drawPage(page, 1800))
        for (const l of await read(bitmap)) parts.push({ ...l, page: n })
        bitmap.close()
      } else scanned++
      page.cleanup()
    }
    return { pages: pdf.numPages, parts, scanned }
  } finally {
    void pdf.loadingTask.destroy()
  }
}
