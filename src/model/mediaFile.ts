import { burstOf } from './burst'
import { decodeHeic } from './heic'
import { isHeic, isPdf, isSvg, isPicture, isVideo, mediaKind, TAKEN, type Camera, type ExifTag, type MediaProps, type PreviewSize, type Turn } from './media'
import { uid } from './ops'
import { sumOf } from './sum'

/*
 * What a file says about itself, read on the device before it is sent: when and where it was
 * taken, the camera, every tag; and small pictures of it where the browser can draw it.
 */

/** Bigger files are not read as a whole. */
/** up to this size `fileHash` is of the whole file */
export const WHOLE = 256 * 1024 * 1024
const HEAD = 8 * 1024 * 1024

/** To recognise the same file again. Very big ones: by size, beginning and end, which is there at once; the checksum of all of it follows (`sumAside`). */
export async function fileHash(file: Blob): Promise<string> {
  if (file.size <= WHOLE) return sumOf(file)
  const ends = new Blob([file.slice(0, HEAD), file.slice(file.size - HEAD)])
  return `${file.size}-${await sumOf(ends)}`
}

type Tag = { description?: string; value?: unknown; computed?: unknown }
const text = (t: Tag | undefined) => {
  const v = t?.description ?? t?.value
  return typeof v === 'string' || typeof v === 'number' ? String(v).split('\0').join('').trim().replace(/^.*(NaN|Infinity).*$/, '') : ''
}
const num = (t: Tag | undefined) => {
  const v = t?.computed ?? t?.value
  if (typeof v === 'number') return v
  if (Array.isArray(v) && typeof v[0] === 'number') return v.length === 2 && v[1] ? v[0] / v[1] : v[0]
  const n = parseFloat(text(t).replace(',', '.'))
  return Number.isFinite(n) ? n : undefined
}

export type FileInfo = { props: MediaProps; exif: ExifTag[]; w?: number; h?: number }

/** Date, place, camera and all tags. Never fails: a file without them has none. */
export async function readFileInfo(file: File): Promise<FileInfo> {
  const none: FileInfo = { props: {}, exif: [] }
  if (isVideo({ name: file.name, mime: file.type })) return { ...none, ...(await (await import('./videoWork')).readVideo(file)) }
  if (!isPicture({ name: file.name, mime: file.type })) return none
  try {
    const { default: ExifReader } = await import('exifreader')
    const data = await (file.size > WHOLE ? file.slice(0, HEAD) : file).arrayBuffer()
    const groups = ExifReader.load(data, { expanded: true, includeUnknown: false }) as unknown as Record<string, Record<string, Tag> | undefined>
    const exif: ExifTag[] = []
    for (const [group, tags] of Object.entries(groups)) {
      if (!tags || ['gps', 'Thumbnail', 'thumbnail'].includes(group) || typeof tags !== 'object') continue
      for (const [name, tag] of Object.entries(tags)) {
        if (name === '_raw' || name === 'MakerNote' || !tag || typeof tag !== 'object') continue
        const v = text(tag)
        if (v && v !== '[Unicode encoded text]') exif.push([group, name, v.slice(0, 2000)])
      }
    }
    const e = { ...groups.file, ...groups.xmp, ...groups.exif } as Record<string, Tag>
    const props: MediaProps = {}
    const taken = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d)/.exec(text(e.DateTimeOriginal) || text(e.DateTimeDigitized) || text(e.DateCreated))
    if (taken && Number(taken[1]) > 1800) props.dates = [{ id: uid(), label: TAKEN, value: `${taken[1]}-${taken[2]}-${taken[3]}T${taken[4]}:${taken[5]}` }]
    const gps = groups.gps as unknown as { Latitude?: number; Longitude?: number } | undefined
    if (gps?.Latitude !== undefined && gps.Longitude !== undefined && (gps.Latitude || gps.Longitude)) props.geo = `${gps.Latitude.toFixed(6)},${gps.Longitude.toFixed(6)}`
    const camera: Camera = {
      make: text(e.Make) || undefined,
      model: text(e.Model) || undefined,
      lens: text(e.LensModel) || undefined,
      focal: num(e.FocalLength),
      focal35: num(e.FocalLengthIn35mmFilm),
      aperture: num(e.FNumber),
      exposure: text(e.ExposureTime) || undefined,
      iso: num(e.ISOSpeedRatings ?? e.PhotographicSensitivity),
      flash: e.Flash ? /fired/i.test(text(e.Flash)) && !/not fire/i.test(text(e.Flash)) : undefined,
      serial: text(e.BodySerialNumber) || text(e.SerialNumber) || undefined,
    }
    const known = Object.fromEntries(Object.entries(camera).filter(([, v]) => v !== undefined)) as Camera
    if (known.model || known.lens || known.aperture) props.camera = known
    const note = groups.exif?.MakerNote?.value, burst = Array.isArray(note) || note instanceof Uint8Array ? burstOf(Uint8Array.from(note)) : undefined
    if (burst) props.burst = burst
    // iPhone and Mac write it into the file
    if (/^screenshot$/i.test(text(e.UserComment))) props.shot = true
    const title = text(groups.iptc?.['Object Name']) || text(groups.xmp?.title)
    if (title) props.title = title
    const words = text(groups.iptc?.['Caption/Abstract']) || text(groups.xmp?.description)
    if (words && words !== title) props.note = words
    return { props, exif }
  } catch {
    return none
  }
}

/** The biggest JPEG inside a camera's RAW file (they carry a finished picture for their own screen). */
export async function jpegInRaw(file: Blob): Promise<Blob | null> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let best: { at: number; w: number } | null = null
  // `indexOf` is a lot faster than looking at each byte here: such a file has 25 to 75 MB
  for (let i = bytes.indexOf(0xff); i >= 0 && i < bytes.length - 4; i = bytes.indexOf(0xff, i + 1)) {
    if (bytes[i + 1] !== 0xd8 || bytes[i + 2] !== 0xff) continue
    // walk the segments up to the one with the size (0xC0–0xC2; 0xC3 is the raw data itself)
    let p = i + 2
    while (p < bytes.length - 9 && bytes[p] === 0xff) {
      const marker = bytes[p + 1], length = (bytes[p + 2] << 8) | bytes[p + 3]
      if (marker >= 0xc0 && marker <= 0xc3) {
        const w = (bytes[p + 7] << 8) | bytes[p + 8]
        if (marker !== 0xc3 && w > (best?.w ?? 0)) best = { at: i, w }
        break
      }
      if (marker === 0xda || length < 2) break
      p += 2 + length
    }
  }
  return best && best.w >= 400 ? file.slice(best.at, file.size, 'image/jpeg') : null
}

/** A drawing made of shapes has no pixels yet: it is drawn this large. */
const DRAWN = 1200
async function drawnSvg(file: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file.type === 'image/svg+xml' ? file : new Blob([file], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || DRAWN, h = img.naturalHeight || DRAWN, k = DRAWN / Math.max(w, h)
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await createImageBitmap(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The file as something this browser can draw (of a video one picture), or null. */
export async function drawable(file: Blob, name: string): Promise<ImageBitmap | null> {
  if (isVideo({ name, mime: file.type })) return (await import('./videoWork')).videoPicture(file)
  const raw = mediaKind({ name, mime: file.type }) === 'raw'
  try {
    if (isPdf({ name, mime: file.type })) return await (await import('./pdf')).firstPage(file)
    if (isSvg({ name, mime: file.type })) return await drawnSvg(file)
    const source = raw ? await jpegInRaw(file) : file
    return source && (await createImageBitmap(source, { imageOrientation: 'from-image' }))
  } catch {
    return isHeic({ name, mime: file.type }) ? decodeHeic(file) : null
  }
}

/** A copy turned clockwise, with at most `most` pixels; null: this browser can't read it. */
export async function turned(file: Blob, turn: Turn, most: number): Promise<Blob | null> {
  const bitmap = await drawable(file, '')
  if (!bitmap) return null
  const { width: w, height: h } = bitmap, k = Math.min(1, Math.sqrt(most / (w * h)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((turn === 180 ? w : h) * k)
  canvas.height = Math.round((turn === 180 ? h : w) * k)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turn * Math.PI) / 180)
  ctx.drawImage(bitmap, (-w * k) / 2, (-h * k) / 2, w * k, h * k)
  bitmap.close()
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.92))
  // photos are written much faster as JPEG; anything else may be see-through
  const type = /jpe?g|hei[cf]/.test(file.type) ? 'image/jpeg' : 'image/webp', out = await encode(type)
  // Safari can't write WebP and gives a PNG, which is only small for what was one
  return !out || out.type === type || file.type === 'image/png' ? out : encode('image/jpeg')
}

/** The whole picture as every browser can show it; null: it can't be read here. */
export async function redrawn(file: Blob, name: string): Promise<Blob | null> {
  const bitmap = await drawable(file, name)
  if (!bitmap) return null
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
}

/** A smaller copy: at most `size` px on its longer side. WebP, or JPEG where the browser can't write that (Safari). */
export async function shrink(bitmap: ImageBitmap, size: PreviewSize): Promise<Blob> {
  const k = Math.min(1, size / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * k))
  canvas.height = Math.max(1, Math.round(bitmap.height * k))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, size === 64 ? 0.7 : 0.78))
  const webp = await encode('image/webp')
  return webp?.type === 'image/webp' ? webp : (await encode('image/jpeg'))!
}
