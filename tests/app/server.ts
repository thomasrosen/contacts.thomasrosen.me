import { SAYS, SAYS_IN_URL, VERSION } from '@/version'
import YProvider from 'y-partyserver/provider'
import * as Y from 'yjs'
import { setMember } from '@/model/areas/list'
import { MAIN, type Right } from '@/model/areas/scope'
import { ROOM } from '@/model/room'
import { tokenFor } from '../../scripts/token.mjs'

/** The server the tests start (see playwright.config.ts). */
export const PORT = 4747
export const URL = `http://localhost:${PORT}`
/** good only for setting the server up (`setup.ts`) */
export const SETUP = 'nur-zum-einrichten'
/** the account all tests share */
export const MAIL = 'test@example.org', PASSWORD = 'nur-zum-testen'
/** what iPhones got in with before there were accounts: it opens nothing any more */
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
    const res = await fetch(`${URL}/api/accounts/first`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-key': first, ...SAYS }, body: JSON.stringify({ person: 'test', name: 'Test', mail: MAIL, password: PASSWORD }) })
    if (!res.ok) throw new Error(`Account: ${res.status}`)
  }
  process.env.TEST_TOKEN = await tokenFor(URL, PASSWORD, 'Tests', MAIL)
}

/**
 * An account for somebody in the address book, as the super admin invites and they accept. Their password is the
 * one of all tests. `right`: what the super admin lets them do in the first area, where everything is that the
 * tests enter; null: nothing, they are not in it.
 */
export async function account(person: string, name: string, mail: string, right: Right | null = 'moderate') {
  const say = async (path: string, body: object, key = '') => {
    const res = await fetch(`${URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-key': key, ...SAYS }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`${path}: ${res.status}`)
    return (await res.json()) as { token: string }
  }
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const key = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey)).toString('base64url')
  const { token: link } = await say('/api/accounts/invite', { person, name }, token())
  await say('/api/invite/accept', { token: link, mail, password: PASSWORD, name: 'Tests', kind: 'device', key })
  if (!right) return
  const d = await device()
  setMember(d.doc, MAIN, person, right)
  await d.close()
}
/** What somebody with an account gets in with. */
export const tokenOf = (mail: string): Promise<string> => tokenFor(URL, PASSWORD, 'Tests', mail)

/** Path of something of the address book, e.g. "/backup". */
export const api = (path: string, key = token()) => `/parties/address-book/${ROOM}${path}?key=${encodeURIComponent(key)}&${SAYS_IN_URL}`

/**
 * Another device without a screen: it has the address book and changes it as the app does. `key`: whose it is,
 * the super admin's if nothing is said; it then has what that account may see.
 */
export async function device(key = token()) {
  const doc = new Y.Doc()
  const provider = new YProvider(`localhost:${PORT}`, ROOM, doc, { party: 'address-book', protocol: 'ws', params: { key, v: VERSION }, disableBc: true })
  await new Promise<void>((resolve) => provider.on('sync', (synced: boolean) => synced && resolve()))
  return {
    doc,
    /** Leaves once the server has everything: it answers with its state, which then holds this device's changes. */
    async close() {
      const other = new Y.Doc()
      const check = new YProvider(`localhost:${PORT}`, ROOM, other, { party: 'address-book', protocol: 'ws', params: { key, v: VERSION }, disableBc: true })
      const mine = Y.encodeStateVector(doc)
      const complete = () => Y.encodeStateAsUpdate(doc, Y.encodeStateVector(other)).length <= Y.encodeStateAsUpdate(doc, mine).length
      while (!complete()) await new Promise((r) => setTimeout(r, 50))
      check.destroy()
      provider.destroy()
    },
  }
}
