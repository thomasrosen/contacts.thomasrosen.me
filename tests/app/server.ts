import YProvider from 'y-partyserver/provider'
import * as Y from 'yjs'
import { ROOM } from '@/model/room'
import { tokenFor } from '../../scripts/token.mjs'

/** The server the tests start (see playwright.config.ts). */
export const PORT = 4747
export const URL = `http://localhost:${PORT}`
/** good only for setting the server up (`setup.ts`) */
export const SETUP = 'nur-zum-einrichten'
/** the account all tests share */
export const MAIL = 'test@example.org', PASSWORD = 'nur-zum-testen'
export const CARDDAV_PASSWORD = 'nur-zum-testen-iphone'

/**
 * What the tests get in with: the token of a session of their own. `setup.ts` signs in once before all of them;
 * it is good for half an hour, longer than they take. The password itself opens nothing but a session.
 * The first time it sets the server up, too.
 */
export const token = () => process.env.TEST_TOKEN ?? ''
export async function signIn() {
  const first = await tokenFor(URL, SETUP, 'Tests').catch(() => undefined)
  if (first) {
    const res = await fetch(`${URL}/api/accounts/first`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-key': first }, body: JSON.stringify({ person: 'test', name: 'Test', mail: MAIL, password: PASSWORD }) })
    if (!res.ok) throw new Error(`Account: ${res.status}`)
  }
  process.env.TEST_TOKEN = await tokenFor(URL, PASSWORD, 'Tests', MAIL)
}

/** Path of something of the address book, e.g. "/backup". */
export const api = (path: string, key = token()) => `/parties/address-book/${ROOM}${path}?key=${encodeURIComponent(key)}`

/** Another device without a screen: it has the whole address book and changes it as the app does. */
export async function device() {
  const doc = new Y.Doc()
  const provider = new YProvider(`localhost:${PORT}`, ROOM, doc, { party: 'address-book', protocol: 'ws', params: { key: token() }, disableBc: true })
  await new Promise<void>((resolve) => provider.on('sync', (synced: boolean) => synced && resolve()))
  return {
    doc,
    /** Leaves once the server has everything: it answers with its state, which then holds this device's changes. */
    async close() {
      const other = new Y.Doc()
      const check = new YProvider(`localhost:${PORT}`, ROOM, other, { party: 'address-book', protocol: 'ws', params: { key: token() }, disableBc: true })
      const mine = Y.encodeStateVector(doc)
      const complete = () => Y.encodeStateAsUpdate(doc, Y.encodeStateVector(other)).length <= Y.encodeStateAsUpdate(doc, mine).length
      while (!complete()) await new Promise((r) => setTimeout(r, 50))
      check.destroy()
      provider.destroy()
    },
  }
}
