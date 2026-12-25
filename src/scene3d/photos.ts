import type { Photo } from './reconstruct'

/** When it was taken: more than 30 photos are compared mostly with the ones before and after them. */
async function takenAt(file: File) {
  try {
    const { default: ExifReader } = await import('exifreader')
    const tags = await ExifReader.load(file)
    return String(tags.DateTimeOriginal?.description ?? '')
  } catch {
    return ''
  }
}

const readable = async (file: File) => {
  try {
    ;(await createImageBitmap(file, { resizeWidth: 16 })).close()
    return true
  } catch {
    return false
  }
}

/** The pictures this browser can read, in the order they were taken, and how many it cannot. */
export async function readPhotos(files: File[]) {
  const found: { photo: Photo; at: string }[] = []
  let unreadable = 0
  for (const file of files) {
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) continue
    if (!(await readable(file))) unreadable++
    else found.push({ photo: { id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }, at: await takenAt(file) })
  }
  found.sort((a, b) => a.at.localeCompare(b.at) || a.photo.file.name.localeCompare(b.photo.file.name, undefined, { numeric: true }))
  return { photos: found.map((f) => f.photo), unreadable }
}
