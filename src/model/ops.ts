import * as Y from 'yjs'
import { getRoots, MULTI_FIELDS, type MultiFieldKey, type YConnection, type YPerson } from './schema'

export const uid = () => crypto.randomUUID()

function stamp(m: Y.Map<unknown>, user: string, created = false) {
  const now = Date.now()
  if (created) {
    m.set('createdAt', now)
    m.set('createdBy', user)
  }
  m.set('updatedAt', now)
  m.set('updatedBy', user)
}

export function createPerson(doc: Y.Doc, user: string, fn = ''): string {
  const id = uid()
  const { persons } = getRoots(doc)
  doc.transact(() => {
    const p = new Y.Map<unknown>()
    persons.set(id, p) // integrate first, then fill (works for nested types too)
    p.set('fn', fn)
    p.set('note', new Y.Text())
    p.set('categories', new Y.Map<boolean>())
    for (const key of Object.keys(MULTI_FIELDS)) p.set(key, new Y.Map<Y.Map<unknown>>())
    stamp(p, user, true)
  })
  return id
}

export function setPersonField(doc: Y.Doc, user: string, id: string, key: string, value: unknown) {
  const p = getRoots(doc).persons.get(id)
  if (!p) return
  doc.transact(() => {
    if (value === '' || value == null) p.delete(key)
    else p.set(key, value)
    stamp(p, user)
  })
}

export function touch(doc: Y.Doc, user: string, m: Y.Map<unknown>) {
  doc.transact(() => stamp(m, user))
}

export function softDeletePerson(doc: Y.Doc, user: string, id: string, deleted = true) {
  const p = getRoots(doc).persons.get(id)
  if (!p) return
  doc.transact(() => {
    if (deleted) {
      p.set('deletedAt', Date.now())
      p.set('deletedBy', user)
    } else {
      p.delete('deletedAt')
      p.delete('deletedBy')
    }
    stamp(p, user)
  })
}

export function getMulti(p: YPerson, key: MultiFieldKey): Y.Map<Y.Map<unknown>> {
  return p.get(key) as Y.Map<Y.Map<unknown>>
}

export function addMultiEntry(doc: Y.Doc, user: string, p: YPerson, key: MultiFieldKey, type: string) {
  doc.transact(() => {
    let list = p.get(key) as Y.Map<Y.Map<unknown>> | undefined
    if (!list) {
      list = new Y.Map()
      p.set(key, list)
    }
    const e = new Y.Map<unknown>()
    list.set(uid(), e)
    e.set('type', type)
    e.set('value', '')
    e.set('order', Date.now())
    stamp(p, user)
  })
}

export function setCategories(doc: Y.Doc, user: string, p: YPerson, tags: string[]) {
  doc.transact(() => {
    let cats = p.get('categories') as Y.Map<boolean> | undefined
    if (!cats) {
      cats = new Y.Map()
      p.set('categories', cats)
    }
    const wanted = new Set(tags.map((t) => t.trim()).filter(Boolean))
    for (const k of [...cats.keys()]) if (!wanted.has(k)) cats.delete(k)
    for (const t of wanted) if (!cats.has(t)) cats.set(t, true)
    stamp(p, user)
  })
}

export function setCore(doc: Y.Doc, id: string, isCore: boolean) {
  const { core } = getRoots(doc)
  if (isCore) core.set(id, true)
  else core.delete(id)
}

/** Find a non-deleted connection between two people (undirected). */
export function findConnection(doc: Y.Doc, a: string, b: string): [string, YConnection] | undefined {
  for (const [id, c] of getRoots(doc).connections) {
    if (c.get('deletedAt')) continue
    const ca = c.get('a'), cb = c.get('b')
    if ((ca === a && cb === b) || (ca === b && cb === a)) return [id, c]
  }
}

/** Connect every pair among `ids` with the given RELATED types (merged into existing connections). */
export function connectAll(doc: Y.Doc, user: string, ids: string[], types: string[]) {
  const { connections } = getRoots(doc)
  doc.transact(() => {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        let c = findConnection(doc, ids[i], ids[j])?.[1]
        if (!c) {
          c = new Y.Map<unknown>()
          connections.set(uid(), c)
          c.set('a', ids[i])
          c.set('b', ids[j])
          c.set('types', new Y.Map<boolean>())
          c.set('note', new Y.Text())
          stamp(c, user, true)
        }
        const t = c.get('types') as Y.Map<boolean>
        for (const type of types) t.set(type, true)
        stamp(c, user)
      }
    }
  })
}

export function softDeleteConnection(doc: Y.Doc, user: string, id: string) {
  const c = getRoots(doc).connections.get(id)
  if (!c) return
  doc.transact(() => {
    c.set('deletedAt', Date.now())
    c.set('deletedBy', user)
    stamp(c, user)
  })
}

export function displayName(p: YPerson | undefined): string {
  if (!p) return '(unbekannt)'
  const fn = (p.get('fn') as string | undefined)?.trim()
  if (fn) return fn
  const parts = [p.get('nGiven'), p.get('nFamily')].filter(Boolean).join(' ').trim()
  return parts || (p.get('nickname') as string) || 'Ohne Namen'
}

export function isDeleted(m: Y.Map<unknown> | undefined) {
  return !m || !!m.get('deletedAt')
}

/** Connections whose both ends exist and are not deleted. */
export function liveConnections(doc: Y.Doc): [string, YConnection][] {
  const { persons, connections } = getRoots(doc)
  const out: [string, YConnection][] = []
  for (const [id, c] of connections) {
    if (c.get('deletedAt')) continue
    if (isDeleted(persons.get(c.get('a') as string)) || isDeleted(persons.get(c.get('b') as string))) continue
    out.push([id, c])
  }
  return out
}

export function seedExample(doc: Y.Doc, user: string) {
  const names = ['Anna Becker', 'Ben Krüger', 'Clara Wolf', 'David Lang', 'Eva Schmidt', 'Felix Braun', 'Greta Hahn', 'Hannes Vogel']
  const ids = names.map((n) => {
    const id = createPerson(doc, user, n)
    const [given, family] = n.split(' ')
    setPersonField(doc, user, id, 'nGiven', given)
    setPersonField(doc, user, id, 'nFamily', family)
    return id
  })
  for (const id of ids.slice(0, 4)) setCore(doc, id, true)
  connectAll(doc, user, ids.slice(0, 4), ['friend'])
  connectAll(doc, user, [ids[0], ids[4]], ['colleague'])
  connectAll(doc, user, [ids[1], ids[5]], ['sibling'])
  connectAll(doc, user, [ids[2], ids[6], ids[7]], ['co-resident', 'friend'])
  connectAll(doc, user, [ids[3], ids[7]], ['neighbor'])
}
