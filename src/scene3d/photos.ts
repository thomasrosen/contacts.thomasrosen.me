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
}

/** "2003:07:05 14:30:00", local time as the camera had it */
function exifTime(text: string) {
  const m = /^(\d{4}):(\d\d):(\d\d)(?: (\d\d):(\d\d):(\d\d))?/.exec(text)
  if (!m) return
  const [y, mo, d, h = 12, mi = 0, s = 0] = m.slice(1).filter(Boolean).map(Number)
  return y > 1800 && mo ? new Date(y, mo - 1, d, h, mi, s).getTime() : undefined
}

async function details(file: File): Promise<Pick<Photo, 'at' | 'lens'>> {
  try {
    const { default: ExifReader } = await import('exifreader')
    const tags = await ExifReader.load(file), lens = Number(tags.FocalLengthIn35mmFilm?.value)
    return { at: exifTime(String(tags.DateTimeOriginal?.description ?? '')), lens: lens > 0 ? lens : undefined }
  } catch {
    return {}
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

/** The pictures this browser can read, and how many it cannot. */
export async function readPhotos(files: File[]) {
  const photos: Photo[] = []
  let unreadable = 0
  for (const file of files) {
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) continue
    const size = await sizeOf(file)
    if (!size) unreadable++
    else photos.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), ...size, ...(await details(file)) })
  }
  return { photos: inOrder(photos), unreadable }
}
