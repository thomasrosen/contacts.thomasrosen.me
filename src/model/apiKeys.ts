import * as Y from 'yjs'
import { isPermission, type Permission } from '../api/permissions'
import { ownRoot, scopeOfRoot } from './areas/scope'
import { getThing, kindOf, resolveWho } from './ops'
import { KIND } from './schema'

/*
 * API keys: with one, a program (an AI over MCP, src/server/mcp.ts) acts in the address book as a person.
 *
 * They are kept in the address book, where only the account they belong to has them (root `@<person>/apiKeys`,
 * src/model/areas/scope.ts): every device of that person can manage them, and the server reads them. A key
 * always acts as the person whose it is. Only a hash is kept: the key itself is shown once, on the device that
 * made it, and is nowhere after that. This file only reads, for the server too. Making and changing them is
 * in apiKeysEdit.ts, which only runs in the browser. Neither the API nor the MCP server knows of them.
 */

export const API_KEYS = 'apiKeys'
export const KEY_PREFIX = 'contacts_'
/** No key works longer than a quarter of a year. */
export const MAX_DAYS = 92
/** So long before the end whoever made it is told. */
export const WARN_DAYS = 31
const DAY = 86_400_000

export type ApiKey = {
  id: string
  title: string
  note: string
  /** SHA-256 of the key, hex */
  hash: string
  /** its last letters, to tell them apart */
  hint: string
  /** the person whose doing it is: always the one whose key it is */
  actsAs: string
  permissions: Permission[]
  expiresAt: number
  createdAt: number
  createdBy: string
  updatedAt?: number
  updatedBy?: string
  /** switched off; it stays in the list of those that were */
  revokedAt?: number
  revokedBy?: string
}

/** The keys of somebody. */
export const keysMap = (doc: Y.Doc, person: string) => doc.getMap<Y.Map<unknown>>(ownRoot(person, API_KEYS))
/** Whether a root holds keys, and whose. */
export const keysOwner = (root: string) => (root.endsWith(`/${API_KEYS}`) ? scopeOfRoot(root)?.replace(/^@/, '') : undefined)
/** All this document has: [whose, id, the key]. A device has only its own, a server those of everybody. */
function keysIn(doc: Y.Doc): [string, string, unknown][] {
  const owners = [...doc.share.keys()].flatMap((root) => keysOwner(root) ?? [])
  return owners.flatMap((person) => [...keysMap(doc, person)].map(([id, m]): [string, string, unknown] => [person, id, m]))
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
function read(doc: Y.Doc, owner: string, id: string, m: unknown): ApiKey | undefined {
  if (!(m instanceof Y.Map) || !/^[0-9a-f]{64}$/.test(str(m.get('hash')))) return undefined
  const createdAt = num(m.get('createdAt')), list = m.get('permissions')
  return {
    id,
    title: str(m.get('title')),
    note: str(m.get('note')),
    hash: str(m.get('hash')),
    hint: str(m.get('hint')),
    // whatever was written into it: a key is its owner's
    actsAs: resolveWho(doc, owner),
    permissions: Array.isArray(list) ? list.filter(isPermission) : [],
    expiresAt: Math.min(num(m.get('expiresAt')), createdAt + MAX_DAYS * DAY),
    createdAt,
    createdBy: resolveWho(doc, m.get('createdBy')),
    updatedAt: num(m.get('updatedAt')) || undefined,
    updatedBy: resolveWho(doc, m.get('updatedBy')) || undefined,
    revokedAt: num(m.get('revokedAt')) || undefined,
    revokedBy: resolveWho(doc, m.get('revokedBy')) || undefined,
  }
}
/** All of them, the newest first. */
export const apiKeys = (doc: Y.Doc): ApiKey[] => keysIn(doc).flatMap(([owner, id, m]) => read(doc, owner, id, m) ?? []).sort((a, b) => b.createdAt - a.createdAt)

/** Whether it still lets anybody in; whoever it acts as must be in the address book. */
export function isLive(doc: Y.Doc, k: ApiKey, now = Date.now()) {
  // by the shell alone: whoever it is may see nothing that was entered about themselves
  const t = getThing(doc, k.actsAs)
  return !k.revokedAt && k.expiresAt > now && kindOf(t) === KIND.person && !t?.get('deletedAt')
}
/** Those somebody made that end soon and have no successor that lasts longer. */
export const endingSoon = (doc: Y.Doc, user: string, now = Date.now()) => {
  const all = apiKeys(doc)
  return all.filter((k) => k.createdBy === user && !k.revokedAt && k.expiresAt > now - 14 * DAY && k.expiresAt < now + WARN_DAYS * DAY && k.expiresAt - k.createdAt > WARN_DAYS * DAY && !all.some((x) => !x.revokedAt && x.title === k.title && x.actsAs === k.actsAs && x.createdAt > k.createdAt))
}
/** The last day a key made then can work. */
export const latestEnd = (createdAt = Date.now()) => createdAt + MAX_DAYS * DAY
export async function hashOf(secret: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
}
