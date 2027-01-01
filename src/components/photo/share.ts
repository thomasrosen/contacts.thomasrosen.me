import { useState } from 'react'
import type { Media } from '@/model/media'
import { uploadOf } from '@/model/mediaStore'
import { mediaFile } from '@/model/mediaPictures'

const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || ('standalone' in navigator && !!navigator.standalone)
/** more than this is not held in memory for the menu of the device */
const MOST = 200e6

/**
 * The one way a file gets out: through the menu of the device on phones and in the installed app,
 * else as a download in a new tab. Never a download in the installed app: there is no way back from it.
 */
export function sendWay(m: Media): 'share' | 'save' | null {
  if (!m.ready) return null
  const app = installed()
  if (app || matchMedia('(pointer: coarse)').matches) {
    if (m.size <= MOST && navigator.canShare?.({ files: [new File([''], m.name, { type: m.mime })] })) return 'share'
    if (app) return null
  }
  return 'save'
}

/** The file fetched last: the menu only opens right after a tap, so it should be there before. */
let kept: { id: string; file: Promise<File> } | null = null
function fileOf(m: Media) {
  if (kept?.id === m.id) return kept.file
  const file = mediaFile(m, false).then((blob) => new File([blob], m.name, { type: m.mime }))
  const mine = { id: m.id, file }
  kept = mine
  // the next tap tries again
  file.catch(() => kept === mine && (kept = null))
  return file
}
/** Fetches it ahead when it is small enough to do so without being asked. */
export const prepareShare = (m: Media) => void (m.size < 30e6 && sendWay(m) === 'share' && fileOf(m).catch(() => {}))

/** Opens the menu of the device with the original (or `own`); `busy` while it is fetched. True: done, false: it needs another tap. */
export function useShare(m: Media) {
  const [busy, setBusy] = useState(false)
  const share = async (own?: File) => {
    if (busy) return false
    setBusy(true)
    try {
      await navigator.share({ files: [own ?? (await fileOf(m))] })
      return true
    } catch (err) {
      // closed without sending is done too; offline, or too long after the tap: once more
      return (err as Error).name === 'AbortError'
    } finally {
      setBusy(false)
    }
  }
  return { busy, share }
}

/** For the same link: gives something made here instead. */
export function saveFile(e: React.MouseEvent, file: Promise<File | null>) {
  e.preventDefault()
  void file.then((f) => f && give(f, f.name))
}
function give(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

/** For a link to a file in the cloud: one that is not there yet comes from this browser. */
export function fromHere(e: React.MouseEvent, m: Media) {
  if (uploadOf(m.id) === undefined || e.defaultPrevented) return
  e.preventDefault()
  void mediaFile(m, false).then((blob) => give(blob, m.name))
}
