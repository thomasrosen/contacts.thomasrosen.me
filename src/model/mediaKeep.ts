import { jsonBody, request } from '@/browser/page'

/* How much room pictures and files get in this browser. What goes when there is too much: src/browser/keep.ts. */

const MB = 1e6, GB = 1e9
export const LIMITS = [25 * MB, 50 * MB, 100 * MB, 250 * MB, GB, 5 * GB, 10 * GB, 50 * GB, Infinity]
const LIMIT_KEY = 'mediaLimit'
/** In bytes; Infinity: as much as wanted. */
export const limit = () => Number(localStorage.getItem(LIMIT_KEY)) || Infinity
export async function setLimit(bytes: number) {
  if (Number.isFinite(bytes)) localStorage.setItem(LIMIT_KEY, String(bytes))
  else localStorage.removeItem(LIMIT_KEY)
  await request('/device/limit', jsonBody(Number.isFinite(bytes) ? bytes : null))
}
/** Removes everything that comes back when it is looked at. */
export const emptyPictures = () => request('/device/empty', { method: 'POST' }).then(() => {})
