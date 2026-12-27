import * as Y from 'yjs'
import { uid } from './ids'
import { hashOf, KEY_PREFIX, keysMap, latestEnd, type ApiKey } from './apiKeys'

/*
 * Making, changing and switching off API keys. Only here, only in the browser, only for whoever is signed
 * in with the password: the change then goes to the server like every other one. Nothing in worker/ or
 * src/api/ may import this file (tests/model/api.test.ts checks it).
 */

if (typeof window === 'undefined' || typeof document === 'undefined') throw new Error('API keys can only be changed in the browser')

export type KeySettings = Pick<ApiKey, 'title' | 'note' | 'actsAs' | 'permissions' | 'expiresAt'>

function put(m: Y.Map<unknown>, s: Partial<KeySettings>, createdAt: number) {
  if (s.title !== undefined) {
    if (!s.title.trim()) throw new Error('An API key needs a title')
    if (m.get('title') !== s.title.trim()) m.set('title', s.title.trim())
  }
  if (s.note !== undefined && (m.get('note') ?? '') !== s.note.trim()) m.set('note', s.note.trim())
  if (s.actsAs && m.get('actsAs') !== s.actsAs) m.set('actsAs', s.actsAs)
  if (s.permissions) m.set('permissions', [...s.permissions])
  if (s.expiresAt) m.set('expiresAt', Math.min(s.expiresAt, latestEnd(createdAt)))
}

/** Makes one and gives the key itself, which is not kept anywhere: it can only be shown now. */
export async function createApiKey(doc: Y.Doc, user: string, s: KeySettings): Promise<{ id: string; secret: string }> {
  if (!user) throw new Error('Nobody is signed in')
  const id = uid((x) => keysMap(doc).has(x)), createdAt = Date.now()
  const random = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  const secret = KEY_PREFIX + random, hash = await hashOf(secret)
  doc.transact(() => {
    const m = new Y.Map<unknown>()
    for (const [k, v] of Object.entries({ hash, hint: secret.slice(-4), createdAt, createdBy: user })) m.set(k, v)
    keysMap(doc).set(id, m)
    put(m, s, createdAt)
  })
  return { id, secret }
}

export function changeApiKey(doc: Y.Doc, user: string, k: ApiKey, s: Partial<KeySettings>) {
  const m = keysMap(doc).get(k.id)
  if (!m || k.revokedAt) return
  doc.transact(() => {
    put(m, s, k.createdAt)
    m.set('updatedAt', Date.now())
    m.set('updatedBy', user)
  })
}

/** For good. The entry stays: that it was switched off must reach every device and the server. */
export function revokeApiKey(doc: Y.Doc, user: string, k: ApiKey) {
  doc.transact(() => {
    const m = keysMap(doc).get(k.id)
    m?.set('revokedAt', Date.now())
    m?.set('revokedBy', user)
  })
}
