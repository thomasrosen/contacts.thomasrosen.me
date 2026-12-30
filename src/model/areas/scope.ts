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
 * (route.ts). The first thing such a client writes is which scope it is for, and whose device it is (root
 * `clients`, `certOf`): by that every server knows where a change belongs and who made it, without building
 * the document (src/server/scopes.ts).
 *
 * This file runs everywhere, so it imports nothing.
 */

/**
 * The area every address book begins with: what was there before there were areas lies in it (move.ts). Made up
 * once like any other id, and the same everywhere: every server moves by itself and has to arrive at the same one.
 * It is stored, and what says no area means this one, so it never changes and stays when the move is gone.
 */
export const MAIN = 'NNQj73u'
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

/** The area somebody gets by themselves; undefined for whoever's id would not fit into the id of an area. */
export const ownAreaId = (person: string) => (isAreaId(`own-${person}`) ? `own-${person}` : undefined)
/** Whose own area it is: nobody else can make it. */
export const ownerOf = (area: string) => (area.startsWith('own-') ? area.slice(4) : undefined)

/**
 * The key in the root of the first area that says whose own area it is: what was there before there were
 * areas was moved into it for them (move.ts). It is called like anybody's own area then.
 */
export const OF = 'of'
/** The key in the root of an area that is deleted: the area everything went to (all.ts). */
export const INTO = 'into'

/**
 * The area that is somebody's own, where what is only theirs goes: the one made for them (`has`: it is there).
 * Without one, the first area as long as it is theirs and only they are in it; else the one that will be made.
 */
export function ownAreaFor(person: string, has: boolean, first: { of?: unknown; people: string[] }): string | undefined {
  return !has && first.of === person && first.people.length === 1 && first.people[0] === person ? MAIN : ownAreaId(person)
}

/** What a client says first: its scope, or [scope, whose device it is]. */
export function certOf(said: unknown): { scope: string; person?: string } | undefined {
  if (typeof said === 'string') return parseScope(said) ? { scope: said } : undefined
  if (!Array.isArray(said) || said.length !== 2 || typeof said[0] !== 'string' || typeof said[1] !== 'string' || !said[1] || !parseScope(said[0])) return undefined
  return { scope: said[0], person: said[1] }
}
