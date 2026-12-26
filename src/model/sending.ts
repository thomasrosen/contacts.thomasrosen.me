import { useSyncExternalStore } from 'react'
import { mediaFault, pendingChanges, readingFiles, retryMedia, transfers, useSending } from './mediaStore'
import { flushTexts, pendingTexts, textFault, useMediaTexts } from './mediaText'
import { flushPendingPhotos, onPhotosChanged, pendingPhotoIds, photoFault } from './photos'

/* Everything besides the address book that this device still has to send, together. */

export type Sending = {
  /** files still to be sent, */
  files: number
  /** and those of them that failed more than once */
  stuck: number
  /** something else waits: changes to files, texts, profile pictures */
  other: boolean
}

export const sendingNow = (): Sending => {
  const list = transfers()
  return { files: list.length + readingFiles(), stuck: list.filter((t) => t.tries > 1).length, other: pendingChanges() > 0 || pendingTexts().length > 0 || pendingPhotoIds().length > 0 }
}
const pictures = () => `${pendingPhotoIds().length} ${photoFault()}`
/** The same, kept up to date. */
export function useSendingNow(): Sending {
  useSending()
  useMediaTexts()
  useSyncExternalStore(onPhotosChanged, pictures)
  return sendingNow()
}

/** Why something in the list of `unsentFiles` was not sent yet. */
export const faultOf = (id: string) => (id === 'pictures' ? photoFault() : (mediaFault(id)?.text ?? textFault(id)))

/** Tries everything again now that waits for its next try; what hangs is given up first. */
export async function retryAll() {
  void flushPendingPhotos()
  await retryMedia()
  await flushTexts()
}
