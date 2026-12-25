import type { Pose } from 'splat.js'
import { isVideo, picturesOf } from './video'

export type Photo = {
  id: string
  file: File
  url: string
  w: number
  h: number
  /** when it was taken; pictures without that information get it by hand */
  at?: number
  /** focal length as on 35 mm film */
  lens?: number
  /** the video it is from, and where in it the camera was then */
  video?: string
  pose?: Pose
}

/** "2003:07:05 14:30:00", local time as the camera had it */
function exifTime(text: string) {
  const m = /^(\d{4}):(\d\d):(\d\d)(?: (\d\d):(\d\d):(\d\d))?/.exec(text)
  if (!m) return
  const [y, mo, d, h = 12, mi = 0, s = 0] = m.slice(1).filter(Boolean).map(Number)
  return y > 1800 && mo ? new Date(y, mo - 1, d, h, mi, s).getTime() : undefined
}

/** "2022-10-Haus.png" or "2022-10-05 Haus.png": a date in front of the name; without a day it is the first of the month. */
function namedTime(name: string) {
  const m = /^(\d{4})-(\d\d)(?:-(\d\d))?(?!\d)/.exec(name)
  if (!m) return
  const [y, mo, d = 1] = m.slice(1).filter(Boolean).map(Number), at = new Date(y, mo - 1, d, 12)
  return y > 1800 && at.getMonth() === mo - 1 && at.getDate() === d ? { from: at.getTime(), to: (m[3] ? new Date(y, mo - 1, d + 1) : new Date(y, mo, 1)).getTime() } : undefined
}

/** What somebody wrote in the name counts more than what the camera thought, unless the camera only knows it better. */
function timeOf(file: File, exif?: number) {
  const named = namedTime(file.name)
  if (!named) return exif
  return exif !== undefined && exif >= named.from - 12 * 3600e3 && exif < named.to ? exif : named.from
}

async function details(file: File): Promise<Pick<Photo, 'at' | 'lens'>> {
  try {
    const { default: ExifReader } = await import('exifreader')
    const tags = await ExifReader.load(file), lens = Number(tags.FocalLengthIn35mmFilm?.value)
    return { at: timeOf(file, exifTime(String(tags.DateTimeOriginal?.description ?? ''))), lens: lens > 0 ? lens : undefined }
  } catch {
    return { at: timeOf(file) }
  }
}

const sizeOf = async (file: File) => {
  try {
    const bitmap = await createImageBitmap(file), { width: w, height: h } = bitmap
    bitmap.close()
    return { w, h }
  } catch {
    return null
  }
}

/** In the order they were taken: more than 30 photos are compared mostly with the ones before and after them. */
export const inOrder = (photos: Photo[]) =>
  photos.toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.file.name.localeCompare(b.file.name, undefined, { numeric: true }))

/** The pictures this browser can read, those of videos too, and how many files it cannot. At most `most` come from all videos together. */
export async function readPhotos(files: File[], most: number, onProgress: (text: string) => void) {
  const photos: Photo[] = []
  let unreadable = 0, videos = files.filter(isVideo).length, room = most
  for (const file of files) {
    if (isVideo(file)) {
      try {
        const video = crypto.randomUUID(), pictures = await picturesOf(file, Math.max(3, Math.floor(room / videos--)), onProgress)
        room -= pictures.length
        for (const { file: picture, ...p } of pictures) photos.push({ id: crypto.randomUUID(), file: picture, url: URL.createObjectURL(picture), ...(await sizeOf(picture))!, at: timeOf(file), video, ...p })
      } catch (e) {
        console.error('[3d]', e)
        unreadable++
      }
      continue
    }
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) continue
    const size = await sizeOf(file)
    if (!size) unreadable++
    else photos.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), ...size, ...(await details(file)) })
  }
  return { photos: inOrder(photos), unreadable }
}
