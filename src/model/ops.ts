import * as Y from 'yjs'
import {
  DEFAULT_CATEGORIES,
  FIELDS,
  getRoots,
  LEGACY_CATEGORIES,
  PALETTE,
  SCHEMA_VERSION,
  type Direction,
  type FieldKey,
  type YCategory,
  type YConnection,
  type YEntry,
  type YPerson,
  type YRelation,
} from './schema'

export const uid = () => crypto.randomUUID()
const order = () => Date.now() + Math.random()

function stamp(m: Y.Map<unknown>, user: string, created = false) {
  const now = Date.now()
  if (created) {
    m.set('createdAt', now)
    m.set('createdBy', user)
  }
  m.set('updatedAt', now)
  m.set('updatedBy', user)
}

export function touch(doc: Y.Doc, user: string, m: Y.Map<unknown>) {
  doc.transact(() => stamp(m, user))
}

const sortByOrder = <T extends Y.Map<unknown>>(list: [string, T][]) =>
  list.sort(([, a], [, b]) => ((a.get('order') as number) ?? 0) - ((b.get('order') as number) ?? 0))

function childMap<T = unknown>(parent: Y.Map<unknown>, key: string): Y.Map<T> {
  let m = parent.get(key) as Y.Map<T> | undefined
  if (!m) {
    m = new Y.Map<T>()
    parent.set(key, m)
  }
  return m
}

// ---------------------------------------------------------------- persons

export type EntryInit = { type?: string; value: string; comment?: string }

export function createPerson(doc: Y.Doc, user: string, init: Partial<Record<FieldKey, string>> = {}): string {
  const id = uid()
  const { persons } = getRoots(doc)
  doc.transact(() => {
    const p = new Y.Map<unknown>()
    persons.set(id, p) // integrate first, then fill
    p.set('entries', new Y.Map())
    p.set('notes', new Y.Map())
    p.set('tags', new Y.Map())
    p.set('photos', new Y.Map())
    for (const [field, value] of Object.entries(init)) if (value) addEntryRaw(p, field as FieldKey, { value })
    stamp(p, user, true)
  })
  return id
}

function addEntryRaw(p: YPerson, field: FieldKey, init: EntryInit, id = uid()): string {
  const e = new Y.Map<unknown>()
  childMap(p, 'entries').set(id, e)
  e.set('field', field)
  e.set('type', init.type ?? FIELDS[field].types?.[0]?.key ?? '')
  e.set('value', init.value)
  if (init.comment) e.set('comment', init.comment)
  e.set('order', order())
  return id
}

export function addEntry(doc: Y.Doc, user: string, p: YPerson, field: FieldKey, init: EntryInit = { value: '' }): string {
  let id = ''
  doc.transact(() => {
    id = addEntryRaw(p, field, init)
    stamp(p, user)
  })
  return id
}

export function setEntry(doc: Y.Doc, user: string, p: YPerson, entryId: string, key: string, value: string) {
  const e = (p.get('entries') as Y.Map<YEntry>)?.get(entryId)
  if (!e) return
  doc.transact(() => {
    if (key === 'comment' && !value) e.delete('comment')
    else e.set(key, value)
    stamp(p, user)
  })
}

export function removeEntry(doc: Y.Doc, user: string, p: YPerson, entryId: string) {
  doc.transact(() => {
    ;(p.get('entries') as Y.Map<YEntry>)?.delete(entryId)
    stamp(p, user)
  })
}

export function entriesOf(p: YPerson | undefined, field?: FieldKey): [string, YEntry][] {
  const entries = p?.get('entries') as Y.Map<YEntry> | undefined
  if (!entries) return []
  const list = [...entries.entries()].filter(([, e]) => !field || e.get('field') === field)
  return sortByOrder(list)
}

export const firstValue = (p: YPerson | undefined, field: FieldKey) =>
  entriesOf(p, field)
    .map(([, e]) => ((e.get('value') as string) ?? '').trim())
    .find(Boolean) ?? ''

export function notesOf(p: YPerson | undefined): [string, Y.Map<unknown>][] {
  const notes = p?.get('notes') as Y.Map<Y.Map<unknown>> | undefined
  return notes ? sortByOrder([...notes.entries()]) : []
}

export function addNote(doc: Y.Doc, user: string, p: YPerson, text = '') {
  doc.transact(() => {
    const n = new Y.Map<unknown>()
    childMap(p, 'notes').set(uid(), n)
    n.set('text', new Y.Text(text))
    n.set('order', order())
    stamp(p, user)
  })
}

export function removeNote(doc: Y.Doc, user: string, p: YPerson, noteId: string) {
  doc.transact(() => {
    ;(p.get('notes') as Y.Map<unknown>)?.delete(noteId)
    stamp(p, user)
  })
}

export function displayName(p: YPerson | undefined): string {
  if (!p) return '(unbekannt)'
  const full = [firstValue(p, 'givenName'), firstValue(p, 'familyName')].filter(Boolean).join(' ')
  if (full) return full
  const nick = firstValue(p, 'nickname')
  if (nick) return nick
  const social = firstValue(p, 'social')
  if (social) return social.startsWith('@') ? social : `@${social}`
  return firstValue(p, 'org') || firstValue(p, 'email') || 'Ohne Namen'
}

export function initials(p: YPerson | undefined): string {
  const g = firstValue(p, 'givenName'), f = firstValue(p, 'familyName')
  if (g || f) return ((g[0] ?? '') + (f[0] ?? '')).toUpperCase()
  return displayName(p).replace(/^@/, '').slice(0, 1).toUpperCase() || '?'
}

export const isDeleted = (m: Y.Map<unknown> | undefined) => !m || !!m.get('deletedAt')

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
      p.delete('mergedInto')
    }
    stamp(p, user)
  })
}

export function setTags(doc: Y.Doc, user: string, p: YPerson, tags: string[]) {
  doc.transact(() => {
    const t = childMap<boolean>(p, 'tags')
    const wanted = new Set(tags.map((x) => x.trim()).filter(Boolean))
    for (const k of [...t.keys()]) if (!wanted.has(k)) t.delete(k)
    for (const k of wanted) if (!t.has(k)) t.set(k, true)
    stamp(p, user)
  })
}

export const tagsOf = (p: YPerson | undefined) => [...((p?.get('tags') as Y.Map<boolean>)?.keys() ?? [])]

export function setCore(doc: Y.Doc, id: string, isCore: boolean) {
  const { core } = getRoots(doc)
  if (isCore) core.set(id, true)
  else core.delete(id)
}

// ---------------------------------------------------------------- photos

export type PhotoInfo = { id: string; addedAt: number; addedBy: string; current: boolean }

export function photosOf(p: YPerson | undefined): PhotoInfo[] {
  const photos = p?.get('photos') as Y.Map<Y.Map<unknown>> | undefined
  if (!photos) return []
  const current = p!.get('photo') as string | undefined
  return [...photos.entries()]
    .filter(([, m]) => !m.get('deletedAt'))
    .map(([id, m]) => ({ id, addedAt: m.get('addedAt') as number, addedBy: m.get('addedBy') as string, current: id === current }))
    .sort((a, b) => b.addedAt - a.addedAt)
}

export const currentPhoto = (p: YPerson | undefined) => {
  const id = p?.get('photo') as string | undefined
  if (!id) return undefined
  const m = (p!.get('photos') as Y.Map<Y.Map<unknown>> | undefined)?.get(id)
  return m && !m.get('deletedAt') ? id : undefined
}

export function addPhoto(doc: Y.Doc, user: string, p: YPerson, photoId: string) {
  doc.transact(() => {
    const m = new Y.Map<unknown>()
    childMap(p, 'photos').set(photoId, m)
    m.set('addedAt', Date.now())
    m.set('addedBy', user)
    p.set('photo', photoId)
    stamp(p, user)
  })
}

export function selectPhoto(doc: Y.Doc, user: string, p: YPerson, photoId: string | null) {
  doc.transact(() => {
    if (photoId) p.set('photo', photoId)
    else p.delete('photo')
    stamp(p, user)
  })
}

/** Old photos stay in the history until deleted here (and are kept in server backups for a while after). */
export function deletePhoto(doc: Y.Doc, user: string, p: YPerson, photoId: string) {
  const m = (p.get('photos') as Y.Map<Y.Map<unknown>> | undefined)?.get(photoId)
  if (!m) return
  doc.transact(() => {
    m.set('deletedAt', Date.now())
    m.set('deletedBy', user)
    if (p.get('photo') === photoId) p.delete('photo')
    stamp(p, user)
  })
}

// ---------------------------------------------------------------- categories

export function liveCategories(doc: Y.Doc): [string, YCategory][] {
  const list = [...getRoots(doc).categories.entries()].filter(([, c]) => !c.get('deletedAt'))
  return sortByOrder(list)
}

export function categoryOf(doc: Y.Doc, id: string) {
  const c = getRoots(doc).categories.get(id)
  return {
    label: (c?.get('label') as string) || '(Kategorie)',
    color: (c?.get('color') as string) || '#94a3b8',
    deleted: !c || !!c.get('deletedAt'),
  }
}

export function createCategory(doc: Y.Doc, user: string, label: string, color?: string): string {
  const id = uid()
  const { categories } = getRoots(doc)
  doc.transact(() => {
    const c = new Y.Map<unknown>()
    categories.set(id, c)
    c.set('label', label)
    c.set('color', color ?? PALETTE[categories.size % PALETTE.length])
    c.set('order', order())
    stamp(c, user, true)
  })
  return id
}

export function updateCategory(doc: Y.Doc, user: string, id: string, key: 'label' | 'color', value: string) {
  const c = getRoots(doc).categories.get(id)
  if (!c) return
  doc.transact(() => {
    c.set(key, value)
    stamp(c, user)
  })
}

export function softDeleteCategory(doc: Y.Doc, user: string, id: string) {
  const c = getRoots(doc).categories.get(id)
  if (!c) return
  doc.transact(() => {
    c.set('deletedAt', Date.now())
    c.set('deletedBy', user)
  })
}

export function categoryUsage(doc: Y.Doc, id: string) {
  let n = 0
  for (const [, c] of liveConnections(doc)) for (const [, r] of relationsOf(c)) if (r.get('category') === id) n++
  return n
}

// ---------------------------------------------------------------- connections

export const flip = (d: Direction): Direction => (d === 'ab' ? 'ba' : d === 'ba' ? 'ab' : 'both')

/** Direction of a relation as seen from `personId`: out = person → other. */
export function dirFor(c: YConnection, r: YRelation, personId: string): 'out' | 'in' | 'both' {
  const d = r.get('dir') as Direction
  if (d === 'both') return 'both'
  const isA = c.get('a') === personId
  return (d === 'ab') === isA ? 'out' : 'in'
}

export function findConnection(doc: Y.Doc, a: string, b: string): [string, YConnection] | undefined {
  for (const [id, c] of getRoots(doc).connections) {
    if (c.get('deletedAt')) continue
    const ca = c.get('a'), cb = c.get('b')
    if ((ca === a && cb === b) || (ca === b && cb === a)) return [id, c]
  }
}

function ensureConnection(doc: Y.Doc, user: string, a: string, b: string): YConnection {
  const found = findConnection(doc, a, b)
  if (found) return found[1]
  const c = new Y.Map<unknown>()
  getRoots(doc).connections.set(uid(), c)
  c.set('a', a)
  c.set('b', b)
  c.set('relations', new Y.Map())
  stamp(c, user, true)
  return c
}

export function relationsOf(c: YConnection | undefined, includeDeletedCategories = false, doc?: Y.Doc): [string, YRelation][] {
  const rels = c?.get('relations') as Y.Map<YRelation> | undefined
  if (!rels) return []
  const live = [...rels.entries()].filter(([, r]) => !r.get('deletedAt'))
  const filtered = includeDeletedCategories || !doc ? live : live.filter(([, r]) => !categoryOf(doc, r.get('category') as string).deleted)
  return sortByOrder(filtered)
}

function addRelationRaw(c: YConnection, category: string, dir: Direction, id = uid(), extra: Record<string, unknown> = {}) {
  const r = new Y.Map<unknown>()
  childMap(c, 'relations').set(id, r)
  r.set('category', category)
  r.set('dir', dir)
  r.set('note', new Y.Text((extra.note as string) ?? ''))
  for (const k of ['start', 'end', 'role', 'place'] as const) if (extra[k]) r.set(k, extra[k])
  r.set('order', order())
  return r
}

/** Add a relation between `from` and `to`; `dir` is relative to (from, to). */
export function addRelation(doc: Y.Doc, user: string, from: string, to: string, category: string, dir: Direction = 'ab') {
  doc.transact(() => {
    const c = ensureConnection(doc, user, from, to)
    addRelationRaw(c, category, c.get('a') === from ? dir : flip(dir))
    stamp(c, user)
  })
}

/**
 * Connect every pair among `ids` with `category`. `dir` is relative to (ids[i], ids[j]) and only
 * meaningful for two people. An existing relation of the same category gets its direction widened.
 */
export function connectAll(doc: Y.Doc, user: string, ids: string[], category: string, dir: Direction = 'both') {
  doc.transact(() => {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const c = ensureConnection(doc, user, ids[i], ids[j])
        const d = c.get('a') === ids[i] ? dir : flip(dir)
        const existing = relationsOf(c).find(([, r]) => r.get('category') === category)
        if (existing) {
          const r = existing[1]
          if (r.get('dir') !== d) r.set('dir', 'both')
        } else addRelationRaw(c, category, d)
        stamp(c, user)
      }
    }
  })
}

export function setRelation(doc: Y.Doc, user: string, c: YConnection, r: YRelation, key: string, value: string) {
  doc.transact(() => {
    if (!value) r.delete(key)
    else r.set(key, value)
    stamp(c, user)
  })
}

export function softDeleteRelation(doc: Y.Doc, user: string, c: YConnection, r: YRelation) {
  doc.transact(() => {
    r.set('deletedAt', Date.now())
    r.set('deletedBy', user)
    stamp(c, user)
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

/** Connections whose both ends are live and that have at least one live relation. */
export function liveConnections(doc: Y.Doc): [string, YConnection][] {
  const { persons, connections } = getRoots(doc)
  const out: [string, YConnection][] = []
  for (const [id, c] of connections) {
    if (c.get('deletedAt')) continue
    if (isDeleted(persons.get(c.get('a') as string)) || isDeleted(persons.get(c.get('b') as string))) continue
    if (!relationsOf(c, false, doc).length) continue
    out.push([id, c])
  }
  return out
}

// ---------------------------------------------------------------- merge

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase()

/**
 * Merge several people into the oldest one. Every field is a list, so nothing conflicts:
 * entries are unioned (exact duplicates dropped), notes, tags and photos are kept,
 * connections are moved over. The others go to the trash with `mergedInto`.
 */
export function mergePersons(doc: Y.Doc, user: string, ids: string[]): string {
  const { persons, connections, core } = getRoots(doc)
  const live = ids.map((id) => [id, persons.get(id)] as const).filter(([, p]) => p && !isDeleted(p)) as [string, YPerson][]
  if (live.length < 2) return ids[0]
  live.sort(([, a], [, b]) => ((a.get('createdAt') as number) ?? 0) - ((b.get('createdAt') as number) ?? 0))
  const [targetId, target] = live[0]

  doc.transact(() => {
    for (const [sourceId, source] of live.slice(1)) {
      // entries
      const have = new Set(entriesOf(target).map(([, e]) => `${e.get('field')}|${norm(e.get('type'))}|${norm(e.get('value'))}`))
      for (const [, e] of entriesOf(source)) {
        if (!norm(e.get('value'))) continue
        const key = `${e.get('field')}|${norm(e.get('type'))}|${norm(e.get('value'))}`
        if (have.has(key)) continue
        have.add(key)
        addEntryRaw(target, e.get('field') as FieldKey, {
          type: e.get('type') as string,
          value: e.get('value') as string,
          comment: e.get('comment') as string | undefined,
        })
      }
      // notes
      const noteTexts = new Set(notesOf(target).map(([, n]) => norm((n.get('text') as Y.Text).toString())))
      for (const [, n] of notesOf(source)) {
        const text = (n.get('text') as Y.Text).toString()
        if (!text.trim() || noteTexts.has(norm(text))) continue
        const m = new Y.Map<unknown>()
        childMap(target, 'notes').set(uid(), m)
        m.set('text', new Y.Text(text))
        m.set('order', order())
      }
      // tags
      const tags = childMap<boolean>(target, 'tags')
      for (const t of tagsOf(source)) tags.set(t, true)
      // photos (history is kept; the target keeps its own current photo if it has one)
      const tPhotos = childMap<Y.Map<unknown>>(target, 'photos')
      const sPhotos = source.get('photos') as Y.Map<Y.Map<unknown>> | undefined
      for (const [pid, m] of sPhotos?.entries() ?? []) {
        if (tPhotos.has(pid) || m.get('deletedAt')) continue
        const copy = new Y.Map<unknown>()
        tPhotos.set(pid, copy)
        copy.set('addedAt', m.get('addedAt'))
        copy.set('addedBy', m.get('addedBy'))
      }
      if (!currentPhoto(target) && currentPhoto(source)) target.set('photo', currentPhoto(source))
      if (core.has(sourceId)) core.set(targetId, true)
      core.delete(sourceId)

      // connections
      for (const [cid, c] of [...connections.entries()]) {
        if (c.get('deletedAt')) continue
        const a = c.get('a') as string, b = c.get('b') as string
        if (a !== sourceId && b !== sourceId) continue
        const other = a === sourceId ? b : a
        if (other === targetId) {
          softDeleteConnection(doc, user, cid)
          continue
        }
        const existing = findConnection(doc, targetId, other)
        if (!existing) {
          c.set(a === sourceId ? 'a' : 'b', targetId) // positions unchanged → directions stay valid
          stamp(c, user)
          continue
        }
        const tc = existing[1]
        for (const [, r] of relationsOf(c)) {
          // direction relative to (source, other) → relative to tc's (a, b)
          const fromSource: Direction = a === sourceId ? (r.get('dir') as Direction) : flip(r.get('dir') as Direction)
          const d = tc.get('a') === targetId ? fromSource : flip(fromSource)
          addRelationRaw(tc, r.get('category') as string, d, uid(), {
            note: (r.get('note') as Y.Text | undefined)?.toString(),
            start: r.get('start'),
            end: r.get('end'),
            role: r.get('role'),
            place: r.get('place'),
          })
        }
        stamp(tc, user)
        softDeleteConnection(doc, user, cid)
      }

      source.set('deletedAt', Date.now())
      source.set('deletedBy', user)
      source.set('mergedInto', targetId)
      stamp(source, user)
    }
    stamp(target, user)
  })
  return targetId
}

// ---------------------------------------------------------------- migration

const LEGACY_FIELDS: Record<string, FieldKey> = {
  nGiven: 'givenName',
  nFamily: 'familyName',
  nAdditional: 'additionalName',
  nPrefix: 'prefix',
  nSuffix: 'suffix',
  nickname: 'nickname',
  bday: 'bday',
  org: 'org',
  title: 'title',
}

/**
 * Bring the document to the current schema. Idempotent and safe to run on several clients at once:
 * it checks every object individually and uses deterministic ids, so concurrent runs write the same data.
 * Runs after the local load and after every server sync (so data from older clients is migrated too).
 */
export function migrate(doc: Y.Doc) {
  const { meta, persons, connections, categories } = getRoots(doc)
  doc.transact(() => {
    for (const [, p] of persons) {
      if (p.get('entries')) continue
      const entries = new Y.Map<YEntry>()
      p.set('entries', entries)
      const put = (id: string, field: FieldKey, value: unknown, type?: string) => {
        if (!value) return
        const e = new Y.Map<unknown>()
        entries.set(id, e)
        e.set('field', field)
        e.set('type', type ?? FIELDS[field].types?.[0]?.key ?? '')
        e.set('value', String(value))
        e.set('order', entries.size)
      }
      for (const [old, field] of Object.entries(LEGACY_FIELDS)) put(`m-${old}`, field, p.get(old))
      const fn = (p.get('fn') as string | undefined)?.trim()
      if (fn && !p.get('nGiven') && !p.get('nFamily')) {
        const i = fn.lastIndexOf(' ')
        if (i > 0) {
          put('m-fn-given', 'givenName', fn.slice(0, i))
          put('m-fn-family', 'familyName', fn.slice(i + 1))
        } else put('m-fn-given', 'givenName', fn)
      }
      for (const key of ['email', 'tel', 'url', 'adr'] as const) {
        const list = p.get(key) as Y.Map<Y.Map<unknown>> | undefined
        for (const [eid, e] of list?.entries() ?? []) put(`m-${eid}`, key, e.get('value'), e.get('type') as string)
      }
      const notes = new Y.Map<Y.Map<unknown>>()
      p.set('notes', notes)
      const oldNote = (p.get('note') as Y.Text | undefined)?.toString()
      if (oldNote) {
        const n = new Y.Map<unknown>()
        notes.set('m-note', n)
        n.set('text', new Y.Text(oldNote))
        n.set('order', 0)
      }
      const tags = new Y.Map<boolean>()
      p.set('tags', tags)
      for (const t of (p.get('categories') as Y.Map<boolean> | undefined)?.keys() ?? []) tags.set(t, true)
      if (!p.get('photos')) p.set('photos', new Y.Map())
      for (const k of [...Object.keys(LEGACY_FIELDS), 'fn', 'email', 'tel', 'url', 'adr', 'note', 'categories']) p.delete(k)
    }

    for (const [, c] of connections) {
      if (c.get('relations')) continue
      const rels = new Y.Map<YRelation>()
      c.set('relations', rels)
      const types = [...((c.get('types') as Y.Map<boolean> | undefined)?.keys() ?? [])]
      const note = (c.get('note') as Y.Text | undefined)?.toString() ?? ''
      types.forEach((t, i) => {
        if (!categories.has(t)) {
          const def = LEGACY_CATEGORIES[t] ?? { label: t, color: '#94a3b8', vcard: '' }
          const cat = new Y.Map<unknown>()
          categories.set(t, cat)
          cat.set('label', def.label)
          cat.set('color', def.color)
          if (def.vcard) cat.set('vcard', def.vcard)
          cat.set('order', 100 + i)
        }
        const r = new Y.Map<unknown>()
        rels.set(`m-${t}`, r)
        r.set('category', t)
        r.set('dir', 'both')
        r.set('note', new Y.Text(i === 0 ? note : ''))
        r.set('order', i)
      })
      c.delete('types')
      c.delete('note')
    }

    DEFAULT_CATEGORIES.forEach((d, i) => {
      if (categories.has(d.id)) return
      const cat = new Y.Map<unknown>()
      categories.set(d.id, cat)
      cat.set('label', d.label)
      cat.set('color', d.color)
      cat.set('vcard', d.vcard)
      cat.set('order', i)
    })

    if (meta.get('schemaVersion') !== SCHEMA_VERSION) meta.set('schemaVersion', SCHEMA_VERSION)
  }, 'migration')
}

// ---------------------------------------------------------------- example data

export function seedExample(doc: Y.Doc, user: string) {
  const names = ['Anna Becker', 'Ben Krüger', 'Clara Wolf', 'David Lang', 'Eva Schmidt', 'Felix Braun', 'Greta Hahn', 'Hannes Vogel']
  const ids = names.map((n) => {
    const [givenName, familyName] = n.split(' ')
    return createPerson(doc, user, { givenName, familyName })
  })
  for (const id of ids.slice(0, 4)) setCore(doc, id, true)
  connectAll(doc, user, ids.slice(0, 4), 'knows', 'both')
  addRelation(doc, user, ids[0], ids[4], 'knows', 'ab')
  connectAll(doc, user, [ids[1], ids[5]], 'sibling', 'both')
  connectAll(doc, user, [ids[2], ids[6], ids[7]], 'knows', 'both')
  addRelation(doc, user, ids[7], ids[3], 'knows', 'ab')
}

// ---------------------------------------------------------------- history

/**
 * Restore a person to the state of an older snapshot (e.g. a server backup). Written as normal new
 * edits, so it syncs to everyone and can itself be undone via a later backup.
 */
export function restorePerson(doc: Y.Doc, user: string, id: string, snapshot: YPerson) {
  const p = getRoots(doc).persons.get(id)
  if (!p) return
  doc.transact(() => {
    const entries = childMap<YEntry>(p, 'entries')
    for (const k of [...entries.keys()]) entries.delete(k)
    for (const [, e] of entriesOf(snapshot))
      addEntryRaw(p, e.get('field') as FieldKey, { type: e.get('type') as string, value: e.get('value') as string, comment: e.get('comment') as string })
    const notes = childMap<Y.Map<unknown>>(p, 'notes')
    for (const k of [...notes.keys()]) notes.delete(k)
    for (const [, n] of notesOf(snapshot)) {
      const m = new Y.Map<unknown>()
      notes.set(uid(), m)
      m.set('text', new Y.Text((n.get('text') as Y.Text).toString()))
      m.set('order', order())
    }
    const tags = childMap<boolean>(p, 'tags')
    for (const k of [...tags.keys()]) tags.delete(k)
    for (const t of tagsOf(snapshot)) tags.set(t, true)
    const photoId = snapshot.get('photo') as string | undefined
    const photos = childMap<Y.Map<unknown>>(p, 'photos')
    if (photoId) {
      let m = photos.get(photoId)
      if (!m) {
        m = new Y.Map<unknown>()
        photos.set(photoId, m)
        m.set('addedAt', Date.now())
        m.set('addedBy', user)
      }
      m.delete('deletedAt')
      p.set('photo', photoId)
    } else p.delete('photo')
    p.delete('deletedAt')
    p.delete('deletedBy')
    p.delete('mergedInto')
    stamp(p, user)
  })
}
