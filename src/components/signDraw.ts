import type { Sign } from '@/model/sign'
import { CORNER, needlePath, POINT, shadesOf } from '@/model/sign'
import { readMark } from '@/model/mark'
import { mediaOf } from '@/model/mediaStore'
import { mediaSrc } from '@/model/mediaPictures'
import { photoSrc } from '@/model/photos'
import { drawMark, drawPath } from './markDraw'
import { symbolPath } from './symbols'

/* The sign of a place or an organisation (model/sign.ts) on a canvas: for the map and the graph. */

const FONT = 'system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

// ---------------------------------------------------------------- the pictures on them

const pictures = new Map<string, HTMLImageElement>()
/** who waits for one that is on its way, and since when one could not be had */
const waiting = new Map<string, Set<() => void>>(), missing = new Map<string, number>()
const AGAIN = 60_000

/** What a sign's picture is known by; '' without one. */
export const pictureKey = (s: Sign) => (s.photo ? `p/${s.photo}` : s.media ? `m/${s.media}/${mediaOf(s.media)?.props.edits?.turn ?? 0}` : '')

/** The picture of a sign, if it is here; else it is fetched, and `then` is called once it came. */
export function pictureOf(s: Sign, then?: () => void): HTMLImageElement | undefined {
  const key = pictureKey(s), here = pictures.get(key)
  if (!key || here || !then || Date.now() - (missing.get(key) ?? 0) < AGAIN) return here
  const others = waiting.get(key)
  if (others) return void others.add(then)
  waiting.set(key, new Set([then]))
  const m = s.media ? mediaOf(s.media) : undefined
  void (async () => {
    const src = s.photo ? await photoSrc(s.photo) : m ? await mediaSrc(m, 400) : null
    if (!src) throw new Error('none')
    const img = new Image()
    img.src = src
    await img.decode()
    pictures.set(key, img)
  })().then(
    () => {
      const all = waiting.get(key)
      waiting.delete(key)
      all?.forEach((f) => f())
    },
    () => {
      waiting.delete(key)
      missing.set(key, Date.now())
    },
  )
}

// ---------------------------------------------------------------- one sign

export type SignLook = {
  dark: boolean
  /** how wide the edge around it is */
  rim?: number
  /** with a point below, all in one piece: never with an edge */
  needle?: boolean
  /** a picture is lightly tinted with the colour, so that a small one still belongs to the others */
  tint?: boolean
  /** only roughly there */
  rough?: boolean
  /** too small for what is on it: only its shape and colour */
  bare?: boolean
}

const outlines = new Map<boolean, Path2D>()
const outline = (org: boolean) => {
  let path = outlines.get(org)
  if (!path) outlines.set(org, (path = new Path2D(needlePath(org))))
  return path
}

type Ctx = CanvasRenderingContext2D
function head(c: Ctx, org: boolean, x: number, y: number, size: number) {
  c.beginPath()
  if (org) c.roundRect(x - size / 2, y - size / 2, size, size, size * CORNER)
  else c.arc(x, y, size / 2, 0, Math.PI * 2)
}

/** Its symbol, its initials, or a dot. */
function glyph(c: Ctx, s: Sign, x: number, y: number, size: number, ink: string) {
  const { icon, emoji } = readMark(s.mark), d = icon && symbolPath(icon)
  c.fillStyle = ink
  if (d) drawPath(c, d, x, y, size * 0.72)
  else if (emoji) drawMark(c, emoji, x, y, size * 0.56, ink, FONT)
  else if (s.org && s.initials) {
    c.font = `600 ${size * (s.initials.length > 1 ? 0.42 : 0.52)}px ${FONT}`
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    const m = c.measureText(s.initials)
    c.fillText(s.initials, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  } else {
    c.beginPath()
    c.arc(x, y, size * 0.15, 0, Math.PI * 2)
    c.fill()
  }
}

/** Draws it with the middle of its head at x, y; `size`: the side of the head with its edge. */
export function drawSign(c: Ctx, s: Sign, x: number, y: number, size: number, look: SignLook, picture?: HTMLImageElement) {
  const { dark, rim = 0, needle, tint, rough, bare } = look, shades = shadesOf(s.mark, dark), side = size - 2 * rim
  c.save()
  const from = (top: number, bottom: number) => {
    const g = c.createLinearGradient(0, top, 0, bottom)
    g.addColorStop(0, shades.top)
    g.addColorStop(1, shades.bottom)
    return g
  }
  const fill = from(y - side / 2, y + side / 2)
  if (needle) {
    c.save()
    c.translate(x, y)
    c.scale(size, size)
    // it is scaled along
    c.fillStyle = from(-0.5, 0.5)
    c.fill(outline(s.org))
    c.restore()
  } else if (rim && !rough) {
    head(c, s.org, x, y, size)
    c.fillStyle = shades.rim
    c.fill()
  }
  // what follows lies on it, without a shadow of its own
  c.shadowColor = 'transparent'
  if (rough) c.globalAlpha *= 0.72
  // on a needle a picture leaves a ring in its colour, so that head and point stay one
  const inner = needle && picture ? side * 0.88 : side
  head(c, s.org, x, y, inner)
  if (picture) {
    c.save()
    c.clip()
    c.fillStyle = s.org ? '#fff' : fill
    c.fillRect(x - size, y - size, size * 2, size * 2)
    c.imageSmoothingQuality = 'high'
    // a logo is shown whole, a photo fills it
    const { naturalWidth: w, naturalHeight: h } = picture, scale = (s.org ? Math.min : Math.max)(inner / w, inner / h)
    c.drawImage(picture, x - (w * scale) / 2, y - (h * scale) / 2, w * scale, h * scale)
    if (tint) {
      c.globalAlpha *= 0.22
      c.fillStyle = fill
      c.fillRect(x - size, y - size, size * 2, size * 2)
    }
    c.restore()
  } else {
    c.fillStyle = fill
    if (!needle) c.fill()
    if (!bare) glyph(c, s, x, y, needle ? side * 0.92 : side, shades.ink)
  }
  if (rough) {
    // a dashed edge: somewhere around here
    head(c, s.org, x, y, size - rim)
    c.globalAlpha /= 0.72
    c.strokeStyle = shades.rim
    c.lineWidth = Math.max(1, rim)
    c.setLineDash([3, 2.5])
    c.stroke()
  }
  c.restore()
}

/** A canvas of so many px, sharp on every screen, with 0, 0 at the top left. */
export function canvasOf(width: number, height: number, ratio = 3) {
  const el = document.createElement('canvas')
  el.width = Math.round(width * ratio)
  el.height = Math.round(height * ratio)
  el.style.cssText = `display:block;width:${width}px;height:${height}px`
  const c = el.getContext('2d')!
  c.scale(ratio, ratio)
  return { el, c, ratio }
}

/** Alone, as large as `size`, without an edge: for a row of several. It is drawn again when its picture has come. */
export function signFace(s: Sign, size: number, dark: boolean) {
  const { el, c } = canvasOf(size, size)
  const draw = () => {
    c.clearRect(0, 0, size, size)
    drawSign(c, s, size / 2, size / 2, size, { dark, tint: true }, pictureOf(s, draw))
  }
  draw()
  return el
}

// ---------------------------------------------------------------- the needle on a map

/** The side of its head, and the room for its shadow. */
export const NEEDLE = 56
const ROOM = 10
/** From the middle of the spot up to the point: it stands on the edge of a small dot. */
const DOT = 9
/** So high is all of it above the spot. */
export const NEEDLE_HEIGHT = Math.round(NEEDLE * (1 + POINT) + DOT / 2)

/**
 * The needle of what is chosen: its point is exactly at the spot, whichever way the map is turned or tilted, and it
 * swings around it for a moment when it is stuck in (`map-needle` in index.css). The element has no size: the spot is
 * where it is. `name` stands below.
 */
export function needleEl(s: Sign, dark: boolean, { name = '', tag = 'div' }: { name?: string; tag?: 'div' | 'button' } = {}) {
  const el = document.createElement(tag), pin = document.createElement('span'), dot = document.createElement('span')
  el.className = 'map-needle'
  pin.className = 'map-needle-pin'
  dot.className = 'map-needle-dot'
  const shades = shadesOf(s.mark, dark), wide = NEEDLE + 2 * ROOM, { el: canvas, c } = canvasOf(wide, NEEDLE * (1 + POINT) + ROOM)
  const draw = () => {
    c.clearRect(0, 0, wide, wide * 2)
    c.save()
    c.shadowColor = 'rgba(0,0,0,.38)'
    c.shadowBlur = 5 * 3
    c.shadowOffsetY = 1.5 * 3
    drawSign(c, s, wide / 2, ROOM + NEEDLE / 2, NEEDLE, { dark, needle: true }, pictureOf(s, draw))
    c.restore()
  }
  draw()
  pin.append(canvas)
  dot.style.cssText = `background:${shades.bottom};border-color:${shades.rim}`
  el.append(dot, pin)
  if (name) {
    const label = document.createElement('span')
    label.className = 'map-label map-needle-name'
    label.textContent = name
    el.append(label)
  }
  return el
}
