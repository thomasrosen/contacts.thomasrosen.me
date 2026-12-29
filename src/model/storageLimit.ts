import { emptyCache, limitPictures } from './cache'
import { limit, setRoom } from './mediaKeep'
import { localStorageUse } from './storage'

/*
 * How much the whole app may take in this browser. The address book always stays, and so does what is
 * not sent yet. First pictures and files get less room, then the map and the models for AI go: all of
 * it comes back when it is needed.
 */

const KEY = 'storageLimit', EVERY = 30 * 60_000
/** pictures get at least so much before something else goes */
const PICTURES = 25e6
export const storageLimit = () => Number(localStorage.getItem(KEY)) || Infinity

let working: Promise<void> | undefined
/** Sees to it that it is kept. */
export const keepLimit = () => (working ??= keep().finally(() => (working = undefined)))
async function keep() {
  const most = storageLimit()
  if (most === Infinity) return
  const others = async () => (({ total, parts }) => total - parts.photos)(await localStorageUse())
  let rest = most - (await others())
  for (const part of ['map', 'similar', 'facts'] as const) {
    if (rest >= PICTURES) break
    await emptyCache([part])
    rest = most - (await others())
  }
  setRoom(Math.max(1, rest))
  await limitPictures(limit())
}
export async function setStorageLimit(bytes: number) {
  if (Number.isFinite(bytes)) localStorage.setItem(KEY, String(bytes))
  else {
    localStorage.removeItem(KEY)
    setRoom(Infinity)
    await limitPictures(limit())
  }
  await keepLimit()
}
/** As long as the app is open. */
export function watchLimit() {
  const look = () => void keepLimit().catch((err) => console.error('limit', err)), first = setTimeout(look, 60_000), timer = setInterval(look, EVERY)
  return () => (clearTimeout(first), clearInterval(timer))
}
