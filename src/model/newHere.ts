/*
 * Whether this browser is new to the address book. Whoever opens it somewhere on the way wants to see
 * something quickly and may pay for every megabyte, and a page can't tell Wi-Fi from mobile data. So
 * on the first day nothing is fetched only because it may be useful some day (every profile
 * picture and laid maps for offline, pictures to compare faces with).
 */

const KEY = 'hereSince'
const DAY = 86_400_000


export function justArrived() {
  let since = localStorage.getItem(KEY)
  if (since === null) {
    // devices from before this was noted have the library already
    since = localStorage.getItem('mediaSince') ? '0' : String(Date.now())
    localStorage.setItem(KEY, since)
  }
  return Date.now() - Number(since) < DAY
}
/** The person asked for less traffic in the browser's or the system's settings. */
export const savesData = () => !!(globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData
