import { ask } from '@/browser/page'
import { pendingChanges, readingFiles, retryHanding, transfers, useSending } from './mediaStore'
import { faultOfChange, textOf, waitingChanges } from './waiting'

/* Everything besides the address book that this browser still has to send, together. */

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
  return { files: list.length + readingFiles(), stuck: list.filter((t) => t.tries > 1).length, other: pendingChanges() > 0 }
}
/** The same, kept up to date. */
export function useSendingNow(): Sending {
  useSending()
  return sendingNow()
}
/** Files, or something about them, that the cloud does not have yet. */
export const hasUnsentFiles = () => {
  const { files, other } = sendingNow()
  return files > 0 || other
}

/** Why something in the list of `unsentFiles` was not sent yet. */
export const faultOf = (id: string) => (id === 'pictures' ? textOf(waitingChanges().find((c) => c.what === 'photo' && c.fault)?.fault) : faultOfChange(id))

/** Tries everything again now that waits for its next try; what hangs is given up first. */
export async function retryAll() {
  retryHanding()
  await ask('/device/wake', { method: 'POST' })
}
