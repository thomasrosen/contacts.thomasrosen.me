import YProvider from 'y-partyserver/provider'
import * as Y from 'yjs'
import { ROOM } from '@/model/room'

/** The server the tests start (see playwright.config.ts). */
export const PORT = 4747
export const URL = `http://localhost:${PORT}`
export const PASSWORD = 'nur-zum-testen'
export const CARDDAV_PASSWORD = 'nur-zum-testen-iphone'

/** Path of something of the address book, e.g. "/backup". */
export const api = (path: string, key = PASSWORD) => `/parties/address-book/${ROOM}${path}?key=${encodeURIComponent(key)}`

/** Another device without a screen: it has the whole address book and changes it as the app does. */
export async function device() {
  const doc = new Y.Doc()
  const provider = new YProvider(`localhost:${PORT}`, ROOM, doc, { party: 'address-book', protocol: 'ws', params: { key: PASSWORD }, disableBc: true })
  await new Promise<void>((resolve) => provider.on('sync', (synced: boolean) => synced && resolve()))
  return {
    doc,
    /** Leaves once the server has everything: it answers with its state, which then holds this device's changes. */
    async close() {
      const other = new Y.Doc()
      const check = new YProvider(`localhost:${PORT}`, ROOM, other, { party: 'address-book', protocol: 'ws', params: { key: PASSWORD }, disableBc: true })
      const mine = Y.encodeStateVector(doc)
      const complete = () => Y.encodeStateAsUpdate(doc, Y.encodeStateVector(other)).length <= Y.encodeStateAsUpdate(doc, mine).length
      while (!complete()) await new Promise((r) => setTimeout(r, 50))
      check.destroy()
      provider.destroy()
    },
  }
}
