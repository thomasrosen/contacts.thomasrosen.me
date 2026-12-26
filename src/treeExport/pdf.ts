import { locale } from '@/i18n'
import cyrillic from '@fontsource-variable/geist/files/geist-cyrillic-wght-normal.woff2?url'
import cyrillicExt from '@fontsource-variable/geist/files/geist-cyrillic-ext-wght-normal.woff2?url'
import latin from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import latinExt from '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2?url'
import vietnamese from '@fontsource-variable/geist/files/geist-vietnamese-wght-normal.woff2?url'
import PDFDocument from 'pdfkit'
import { photoSrc } from '@/model/photos'
import { COLOURS, drawCover, fontOf, photosOf, type Scene, type Shape } from './scene'

/*
 * The family tree as a PDF on one A4 page: lines and letters stay lines and letters (sharp at any
 * size, can be searched and copied), only photos are pictures. Tagged for screen readers: a
 * heading per generation, below it everyone with whose child and partner they are.
 */

const A4 = [595.28, 841.89] as const
/** The app's font comes in pieces, each with some of the letters. */
const FONT_FILES = [latin, latinExt, cyrillic, cyrillicExt, vietnamese]
const WEIGHTS = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold' } as const
type Weight = keyof typeof WEIGHTS
type TextShape = Extract<Shape, { kind: 'text' }>

/** What is used of pdfkit beyond its types. */
type Pdf = PDFKit.PDFDocument & { _fontFamilies: Record<string, unknown>; _font: { font: { hasGlyphForCodePoint: (c: number) => boolean } } }

export async function treePdf(scene: Scene, look: 'light' | 'contrast'): Promise<Blob> {
  const ink = { ...COLOURS[look], ground: '#ffffff' }
  const flat = scene.width > scene.height
  const doc = new PDFDocument({ size: 'A4', layout: flat ? 'landscape' : 'portrait', margin: 0, tagged: true, lang: locale, displayTitle: true, pdfVersion: '1.7', font: null as unknown as string, info: { Title: scene.title } }) as Pdf
  const chunks: Uint8Array<ArrayBuffer>[] = []
  doc.on('data', (c: Uint8Array<ArrayBuffer>) => chunks.push(c))
  const done = new Promise<void>((r, fail) => doc.on('end', r).on('error', fail))

  const photos = await photosOf(scene, photoSrc)
  const files = new Map<string, ArrayBuffer>()
  const pickFont = (file: string, weight: Weight) => {
    const key = `${WEIGHTS[weight]} ${file}`
    if (!doc._fontFamilies[key]) {
      doc.registerFont(key, files.get(file)!, WEIGHTS[weight])
      // all weights have the same name in the file, and pdfkit would take the first for all of them
      delete doc._fontFamilies['Geist-Regular']
    }
    doc.font(key)
  }
  /** Which piece of the font has a letter; null: none. Read when they are needed. */
  const fileOf = new Map<string, string | null>()
  for (const p of scene.parts)
    for (const s of p.shapes)
      if (s.kind === 'text')
        for (const c of s.text) {
          if (fileOf.has(c)) continue
          fileOf.set(c, null)
          for (const file of FONT_FILES) {
            if (!files.has(file)) files.set(file, await fetch(file).then((r) => r.arrayBuffer()))
            pickFont(file, s.weight)
            if (!doc._font.font.hasGlyphForCodePoint(c.codePointAt(0)!)) continue
            fileOf.set(c, file)
            break
          }
        }

  const [w, h] = flat ? [A4[1], A4[0]] : A4
  const k = Math.min(w / scene.width, h / scene.height)
  doc.translate((w - scene.width * k) / 2, (h - scene.height * k) / 2).scale(k).translate(-scene.x, -scene.y)
  doc.lineCap('round').lineJoin('round')

  const write = (s: TextShape) => {
    doc.fillColor(ink[s.ink])
    const letters = [...s.text]
    if (letters.some((c) => fileOf.get(c) === null)) return writePicture(s)
    const runs: { file: string; text: string }[] = []
    for (const c of letters) {
      const file = fileOf.get(c)!
      if (runs.at(-1)?.file === file) runs.at(-1)!.text += c
      else runs.push({ file, text: c })
    }
    doc.fontSize(s.size)
    const wide = runs.map((r) => {
      pickFont(r.file, s.weight)
      return doc.widthOfString(r.text)
    })
    let x = s.align === 'middle' ? s.x - wide.reduce((a, b) => a + b, 0) / 2 : s.x
    runs.forEach((r, i) => {
      pickFont(r.file, s.weight)
      doc.text(r.text, x, s.y, { lineBreak: false, baseline: 'alphabetic' })
      x += wide[i]
    })
  }
  /** Letters the font doesn't have (Arabic, Chinese …): as the browser draws them. */
  const writePicture = (s: TextShape) => {
    const FINE = 8
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.font = fontOf(s.weight, s.size)
    const width = ctx.measureText(s.text).width + 4, height = s.size * 2
    canvas.width = width * FINE
    canvas.height = height * FINE
    ctx.scale(FINE, FINE)
    ctx.font = fontOf(s.weight, s.size)
    ctx.fillStyle = ink[s.ink]
    ctx.fillText(s.text, 2, s.size * 1.4)
    doc.image(canvas.toDataURL('image/png'), s.align === 'middle' ? s.x - width / 2 : s.x - 2, s.y - s.size * 1.4, { width, height })
  }
  const pictures = new Map<string, string>()
  const picture = (id: string, img: HTMLImageElement) => {
    let src = pictures.get(id)
    if (src) return src
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 256, 256)
    ctx.imageSmoothingQuality = 'high'
    drawCover(ctx, img, 0, 0, 256)
    pictures.set(id, (src = canvas.toDataURL('image/jpeg', 0.85)))
    return src
  }
  const draw = (s: Shape) => {
    if (s.kind === 'text') return write(s)
    if (s.kind === 'path') {
      doc.path(s.d).lineWidth(s.width).strokeColor(ink.line)
      if (s.dash) doc.dash(s.dash[0], { space: s.dash[1] })
      if (s.fill) doc.fillAndStroke(ink.line, ink.line)
      else doc.stroke()
      if (s.dash) doc.undash()
      return
    }
    const img = s.kind === 'photo' ? photos.get(s.id) : undefined
    if (s.kind === 'circle') doc.circle(s.x, s.y, s.r).lineWidth(2).fillAndStroke(ink.ground, ink.line)
    else if (img && s.kind === 'photo') {
      doc.save().circle(s.x, s.y, s.r).clip()
      doc.image(picture(s.id, img), s.x - s.r, s.y - s.r, { width: s.r * 2, height: s.r * 2 })
      doc.restore()
    } else doc.circle(s.x, s.y, s.r).fill(doc.linearGradient(s.x, s.y - s.r, s.x, s.y + s.r).stop(0, ink.blank[0]).stop(1, ink.blank[1]))
  }

  const root = doc.struct('Document')
  doc.addStructure(root)
  for (const p of scene.parts) {
    const all = (shapes: Shape[]) => () => {
      doc.opacity(p.faint ? ink.faint : 1)
      shapes.forEach(draw)
    }
    if (p.role === 'decor') {
      doc.markContent('Artifact', { type: 'Layout' })
      all(p.shapes)()
      doc.endMarkedContent()
      continue
    }
    if (p.role === 'heading') {
      root.add(doc.struct('H1', { actual: p.shapes.flatMap((s) => (s.kind === 'text' ? [s.text] : [])).join(', ') }, all(p.shapes)))
      continue
    }
    // the name first, then the picture (or the initials)
    const from = p.shapes.findIndex((s) => s.kind === 'photo' || s.kind === 'blank')
    const label = p.shapes.slice(0, from)
    root.add(doc.struct('P', {}, [doc.struct('Span', { actual: p.name }, all(label)), doc.struct('Figure', { alt: p.says }, all(p.shapes.slice(from)))]))
  }
  root.end()
  doc.end()
  await done
  return new Blob(chunks, { type: 'application/pdf' })
}
