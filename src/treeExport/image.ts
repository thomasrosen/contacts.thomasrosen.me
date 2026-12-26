import { tr } from '@/i18n'
import { photoSrc } from '@/model/photos'
import { COLOURS, drawCover, fontOf, photosOf, type Scene } from './scene'

/** Pixels a canvas may have: iPhones and iPads give up above 16.7 million. */
const MAX_PIXELS = matchMedia('(pointer: coarse)').matches ? 16_700_000 : 100_000_000
const MAX_SIDE = 16_000

/** The family tree as a JPEG, twice as fine as on the screen where that is possible. */
export async function treeJpeg(scene: Scene, theme: 'light' | 'dark'): Promise<Blob> {
  const { width, height } = scene
  const texts = scene.parts.flatMap((p) => p.shapes.flatMap((s) => (s.kind === 'text' ? [s.text] : []))).join('')
  const [photos] = await Promise.all([photosOf(scene, photoSrc), ...[400, 500, 600].map((w) => document.fonts.load(fontOf(w, 13), texts))])
  const k = Math.min(2, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(width * k)
  canvas.height = Math.floor(height * k)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(tr('treeImage.no-room'))
  const ink = COLOURS[theme]
  ctx.fillStyle = ink.ground
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(k, 0, 0, k, -scene.x * k, -scene.y * k)
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.imageSmoothingQuality = 'high'
  for (const part of scene.parts) {
    ctx.globalAlpha = part.faint ? ink.faint : 1
    for (const s of part.shapes) {
      if (s.kind === 'text') {
        ctx.font = fontOf(s.weight, s.size)
        ctx.fillStyle = ink[s.ink]
        ctx.textAlign = s.align === 'middle' ? 'center' : 'left'
        ctx.fillText(s.text, s.x, s.y)
      } else if (s.kind === 'path') {
        ctx.strokeStyle = ink.line
        ctx.lineWidth = s.width
        ctx.setLineDash(s.dash ?? [])
        ctx.stroke(new Path2D(s.d))
        if (s.fill) {
          ctx.fillStyle = ink.line
          ctx.fill(new Path2D(s.d))
        }
        ctx.setLineDash([])
      } else {
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
        const img = s.kind === 'photo' ? photos.get(s.id) : undefined
        if (s.kind === 'circle') {
          ctx.fillStyle = ink.ground
          ctx.strokeStyle = ink.line
          ctx.lineWidth = 2
          ctx.fill()
          ctx.stroke()
        } else if (img) {
          ctx.save()
          ctx.clip()
          drawCover(ctx, img, s.x - s.r, s.y - s.r, s.r * 2)
          ctx.restore()
        } else {
          const g = ctx.createLinearGradient(0, s.y - s.r, 0, s.y + s.r)
          g.addColorStop(0, ink.blank[0])
          g.addColorStop(1, ink.blank[1])
          ctx.fillStyle = g
          ctx.fill()
        }
      }
    }
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  // give the memory back at once (Safari keeps it for a while otherwise)
  canvas.width = canvas.height = 0
  if (!blob) throw new Error(tr('treeImage.too-large'))
  return blob
}
