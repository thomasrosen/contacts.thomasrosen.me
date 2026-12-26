import { tr } from '../i18n'
import * as decoding from 'lib0/decoding'
import * as Y from 'yjs'
import { keepMedia, pendingMedia } from './mediaStore'
import { keepTexts, pendingTexts } from './mediaText'
import { pendingPhotoIds } from './photos'
import { ROOM } from './room'
import { keepDocument, type Sync } from './sync'
import type { Clocks, Unsent } from './unsentIn'

/*
 * What is only on this device yet: changes to the address book, and files. Everything of it is stored
 * here as soon as it is made (IndexedDB), so neither a reload nor an update loses it; it is sent when
 * the server can be reached.
 */

// ---------------------------------------------------------------- what the server has

const KEY = 'serverHas'

const encode = (sv: Clocks) => btoa(String.fromCharCode(...Y.encodeStateVector(sv)))
/** As far as this device knows: up to which change of whom the server has everything. null: never heard. */
export function serverHas(): Clocks | null {
  try {
    const saved = localStorage.getItem(KEY)
    return saved ? Y.decodeStateVector(Uint8Array.from(atob(saved), (c) => c.charCodeAt(0))) : null
  } catch {
    return null
  }
}

/** Asks the server: it says what it has as soon as a connection is open. false: not reached. */
export function askServer(key: string, timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/parties/address-book/${ROOM}?key=${encodeURIComponent(key)}`)
    ws.binaryType = 'arraybuffer'
    const done = (ok: boolean) => {
      clearTimeout(timer)
      ws.onmessage = ws.onerror = ws.onclose = null
      ws.close()
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), timeoutMs)
    ws.onerror = ws.onclose = () => done(false)
    ws.onmessage = ({ data }) => {
      if (typeof data === 'string') return
      const d = decoding.createDecoder(new Uint8Array(data as ArrayBuffer))
      // a sync message, step 1: the state vector
      if (decoding.readVarUint(d) !== 0 || decoding.readVarUint(d) !== 0) return
      localStorage.setItem(KEY, encode(Y.decodeStateVector(decoding.readVarUint8Array(d))))
      done(true)
    }
  })
}

/** Keeps `serverHas` up to date while there is a connection, so it is known later without one. */
export function watchServer({ doc, provider, key }: Sync) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = () => {
    clearTimeout(timer)
    timer = setTimeout(() => provider.wsconnected && void askServer(key), 5000)
  }
  const onSync = (synced: boolean) => synced && soon()
  // also what came from others: else it would look like changes made here
  provider.on('sync', onSync)
  doc.on('update', soon)
  if (provider.synced) soon()
  return () => {
    clearTimeout(timer)
    provider.off('sync', onSync)
    doc.off('update', soon)
  }
}

// ---------------------------------------------------------------- files, and all together

/** Photos and files, what was changed about them, and texts in them. */
export function unsentFiles(): Unsent[] {
  const out = new Map<string, Unsent>()
  for (const { id, name, what } of [...pendingMedia(), ...pendingTexts()]) {
    const known = out.get(id)
    if (!known) out.set(id, { id, title: name, kind: tr('unsent.file'), what: [what], n: 1 })
    else if (!known.what.includes(what)) out.set(id, { ...known, what: [...known.what, what], n: known.n + 1 })
  }
  const pictures = pendingPhotoIds().length
  if (pictures) out.set('pictures', { id: 'pictures', title: tr('unsent.n-pictures', { n: pictures }), kind: '', what: [], n: pictures })
  return [...out.values()]
}

/** Only the changes, to be put back in with "Backup (.yjs)…"; what is in it already does no harm. */
export const unsentUpdate = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc, Y.encodeStateVector(serverHas() ?? new Map()))

/** Makes sure that all of it is really stored on this device. false: this browser keeps nothing. */
export async function keepAll(): Promise<boolean> {
  return (await Promise.all([keepDocument(), keepMedia(), keepTexts()])).every(Boolean)
}
