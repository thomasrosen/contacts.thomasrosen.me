/*
 * Work that can take the whole page with it: a picture or a video that needs more memory than there
 * is. A page that dies in the middle of it starts again, comes to the same file and dies again, for
 * as long as it is open.
 *
 * So before such work begins it is written down which file it is about (`guarded`), and struck out when
 * it is over. A page that finds the note of a page that is not there any more knows that that one ended
 * in the middle of it: leaving or closing a page strikes its notes out first. A file this happened to
 * twice is left alone on this device (`leftAlone`). Other devices still try it, and whoever asks for
 * all photos to be looked at once more gets all of them tried again (`tryAgain`).
 *
 * Only for what the app does by itself. What somebody asks for by opening a file is tried every time.
 */

/** one for each page that is open, with the files it works on */
const NOTE = 'working-on '
/** how often a page ended while it worked on a file */
const STRUCK = 'ended-at'
/** from then on a file is left alone */
const TWICE = 2
/** so many are remembered, the oldest go first */
const MOST = 500
const lockOf = (page: string) => `working ${page}`

export type Strikes = Record<string, number>

/** What is known after pages ended in the middle of these files. */
export function struck(strikes: Strikes, files: string[], most = MOST): Strikes {
  const next = { ...strikes }
  for (const key of new Set(files)) {
    const n = (next[key] ?? 0) + 1
    // the last one named goes last
    delete next[key]
    next[key] = n
  }
  return Object.fromEntries(Object.entries(next).slice(-most))
}
/** The notes of pages that are gone: which files they were about, and what they were written down under. */
export function notesLeft(stored: Record<string, string | null>, alive: (page: string) => boolean): { files: string[]; keys: string[] } {
  const files: string[] = [], keys: string[] = []
  for (const [key, value] of Object.entries(stored)) {
    if (!key.startsWith(NOTE) || alive(key.slice(NOTE.length))) continue
    keys.push(key)
    try {
      const list: unknown = JSON.parse(value ?? '[]')
      if (Array.isArray(list)) files.push(...list.filter((x): x is string => typeof x === 'string'))
    } catch {
      // nobody knows what it said
    }
  }
  return { files, keys }
}

const page = globalThis.crypto?.randomUUID?.() ?? String(Math.random())
/** what this page works on right now, and how many times at once */
const mine = new Map<string, number>()
const store = () => globalThis.localStorage
let strikes: Strikes = {}
let shown = true

function read(): Strikes {
  try {
    const all: unknown = JSON.parse(store()?.getItem(STRUCK) ?? '{}')
    return all && typeof all === 'object' ? (all as Strikes) : {}
  } catch {
    return {}
  }
}
function write() {
  try {
    if (!shown || !mine.size) store()?.removeItem(NOTE + page)
    else store()?.setItem(NOTE + page, JSON.stringify([...mine.keys()]))
  } catch {
    // no room: then nothing is noticed
  }
}

/** A phone ends a page that is not looked at whenever it needs the room: that says nothing about the file. */
const phone = () => /iphone|ipad|android/i.test(globalThis.navigator?.userAgent ?? '')

/** Looked through once at the start; nothing is begun before. */
const ready: Promise<void> = (async () => {
  const locks = globalThis.navigator?.locks
  // without them nobody can tell a page that ended from one that is open in another tab
  if (!store() || !locks) return
  strikes = read()
  // held for as long as this page is there
  void locks.request(lockOf(page), () => new Promise(() => {}))
  const held = new Set(((await locks.query()).held ?? []).map((l) => l.name))
  const all = Object.fromEntries(Object.keys(store()).map((key) => [key, store().getItem(key)]))
  const { files, keys } = notesLeft(all, (other) => other === page || held.has(lockOf(other)))
  for (const key of keys) store().removeItem(key)
  if (!files.length) return
  // another tab may have counted something meanwhile
  strikes = struck(read(), files)
  store().setItem(STRUCK, JSON.stringify(strikes))
  console.error('the page ended while it worked on', files.join(', '))
})().catch((err) => console.error('guard', err))

globalThis.addEventListener?.('pagehide', () => {
  shown = false
  write()
})
globalThis.addEventListener?.('pageshow', () => {
  shown = true
  write()
})
globalThis.document?.addEventListener('visibilitychange', () => {
  if (!phone()) return
  shown = document.visibilityState === 'visible'
  write()
})
// counted by another tab
globalThis.addEventListener?.('storage', (e) => {
  if (e.key === STRUCK) strikes = read()
})

/** A page ended twice while it worked on this: nothing here begins it again by itself. */
export const leftAlone = (key: string) => (strikes[key] ?? 0) >= TWICE

export class LeftAlone extends Error {
  constructor(key: string) {
    super(`left alone: ${key}`)
    this.name = 'LeftAlone'
  }
}

/** Does `work` on a file, `key` says which one and what. Throws `LeftAlone` when that is not tried any more. */
export async function guarded<T>(key: string, work: () => Promise<T>): Promise<T> {
  await ready
  if (leftAlone(key)) throw new LeftAlone(key)
  mine.set(key, (mine.get(key) ?? 0) + 1)
  write()
  try {
    return await work()
  } finally {
    const n = (mine.get(key) ?? 1) - 1
    if (n > 0) mine.set(key, n)
    else mine.delete(key)
    write()
  }
}

/** Somebody wants everything tried once more. */
export function tryAgain() {
  strikes = {}
  try {
    store()?.removeItem(STRUCK)
  } catch {
    // nothing was kept then
  }
}
