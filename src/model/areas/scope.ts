/*
 * Areas ("Bereiche"): who sees what. One document holds everything, and every server sends an account only
 * the scopes it may read. A scope is what is always sent together:
 *
 * - `*`          the shells: that an object exists, its kind, what it was merged into. Everybody with an
 *                account has them. Roots `objects` and `book`.
 * - `<area>`     what lies in an area: every entry of an object (the children of its `props`), and the
 *                roots `<area>/labels`, `/words`, `/core`, `/inbox`.
 * - `<area>!`    who is in the area and what it is called: root `area/<area>`. Only who moderates writes it.
 * - `@<person>`  only for that account: root `@<person>/apiKeys`.
 *
 * Yjs can only leave out whole clients, so every device writes each scope under a client id of its own
 * (route.ts). The first thing such a client writes is which scope it is for (root `clients`): by that every
 * server knows where a change belongs without building the document (src/server/scopes.ts).
 *
 * This file runs everywhere, so it imports nothing.
 */

/** The area every address book begins with: what was there before there were areas lies in it. */
export const MAIN = 'main'
export const SHELL = '*'
/** Trusted servers keep what they can't place under this one; it goes to nobody who is only an account. */
export const UNKNOWN = '?'

export const OBJECTS = 'objects'
export const BOOK = 'book'
export const CLIENTS = 'clients'
const RESERVED = new Set(['area', OBJECTS, BOOK, CLIENTS])

export const isAreaId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(s) && !RESERVED.has(s)

export const membersOf = (area: string) => `${area}!`
export const ownOf = (person: string) => `@${person}`
/** The root that says who is in an area. */
export const areaRoot = (area: string) => `area/${area}`
/** A root of an area: its labels, names in other languages, core members, notifications. */
export const inArea = (area: string, name: string) => `${area}/${name}`
/** A root only one account has. */
export const ownRoot = (person: string, name: string) => `@${encodeURIComponent(person)}/${name}`

export type Scope = { kind: 'shell' } | { kind: 'area' | 'members'; area: string } | { kind: 'own'; person: string }
export function parseScope(scope: unknown): Scope | undefined {
  if (typeof scope !== 'string') return undefined
  if (scope === SHELL) return { kind: 'shell' }
  if (scope.startsWith('@')) return scope.length > 1 && scope.length < 200 ? { kind: 'own', person: scope.slice(1) } : undefined
  if (scope.endsWith('!')) return isAreaId(scope.slice(0, -1)) ? { kind: 'members', area: scope.slice(0, -1) } : undefined
  return isAreaId(scope) ? { kind: 'area', area: scope } : undefined
}

/** The scope a root belongs to. undefined: no root of an address book with areas. */
export function scopeOfRoot(name: string): string | undefined {
  if (name === OBJECTS || name === BOOK) return SHELL
  const cut = name.indexOf('/')
  if (cut < 1) return undefined
  const first = name.slice(0, cut), rest = name.slice(cut + 1)
  if (first === 'area') return isAreaId(rest) ? membersOf(rest) : undefined
  if (first.startsWith('@')) {
    try {
      const person = decodeURIComponent(first.slice(1))
      return person && !rest.includes('/') ? ownOf(person) : undefined
    } catch {
      return undefined
    }
  }
  return isAreaId(first) && !rest.includes('/') ? first : undefined
}

export type Right = 'read' | 'write' | 'moderate'
export const RIGHTS: Right[] = ['read', 'write', 'moderate']
export const isRight = (x: unknown): x is Right => RIGHTS.includes(x as Right)
/** Whether a right is at least another one. */
export const atLeast = (has: Right | undefined, needs: Right) => !!has && RIGHTS.indexOf(has) >= RIGHTS.indexOf(needs)
/** The key of somebody in the root of an area. */
export const MEMBER = 'm/'
