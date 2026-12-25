import type { Media } from '@/model/media'
import { downloadUrl, fileUrl } from '@/model/mediaStore'

/** The file that was fetched last: iOS only opens its menu right after a tap, a slow one needs a second. */
let ready: { id: string; file: File } | null = null

const save = (m: Media) => {
  const a = document.createElement('a')
  Object.assign(a, { href: downloadUrl(m.id), download: m.name })
  a.click()
}

/** The original, through the menu of the device; where there is none, or for something huge, it is saved. */
export async function sharePhoto(m: Media) {
  const may = (file: File) => !!navigator.canShare?.({ files: [file] })
  if (m.size > 200e6 || !may(new File([''], m.name, { type: m.mime }))) return save(m)
  try {
    if (ready?.id !== m.id) {
      const res = await fetch(fileUrl(m.id))
      if (!res.ok) return
      ready = { id: m.id, file: new File([await res.blob()], m.name, { type: m.mime }) }
    }
    await navigator.share({ files: [ready.file] })
  } catch {
    /* closed again, offline, or it took too long for this tap: the next one has the file */
  }
}
