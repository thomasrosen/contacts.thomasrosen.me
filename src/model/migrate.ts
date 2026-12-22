import * as Y from 'yjs'
import { DEFAULT_CATEGORIES, getRoots, KIND, SCHEMA_VERSION, type YThing } from './schema'

/*
 * Runs on the server (Durable Object) when it starts, so the conversion happens exactly once
 * and no two offline devices can migrate concurrently. Clients also run it on throw-away copies
 * (old backups) to display them. Relative imports only: the worker bundles this file.
 */

const ORIGIN = 'migration'

/** v2 entry types → human labels (labels are free text from v3 on). */
const TYPE_LABELS: Record<string, string> = {
  cell: 'Mobil',
  home: 'Privat',
  work: 'Arbeit',
  other: 'Sonstige',
  instagram: 'Instagram',
  threads: 'Threads',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  x: 'X',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  twitch: 'Twitch',
  discord: 'Discord',
  telegram: 'Telegram',
  signal: 'Signal',
  whatsapp: 'WhatsApp',
  github: 'GitHub',
}

type Stamp = { at: number; by: string }

export function newProp(key: string, value: string | Y.Text, order: number, stamp: Stamp, extra: { label?: string; comment?: string } = {}) {
  const m = new Y.Map<unknown>()
  m.set('key', key)
  m.set('value', value)
  if (extra.label) m.set('label', extra.label)
  if (extra.comment) m.set('comment', extra.comment)
  m.set('order', order)
  m.set('createdAt', stamp.at)
  m.set('createdBy', stamp.by)
  m.set('updatedAt', stamp.at)
  m.set('updatedBy', stamp.by)
  return m
}

export function newThing(kind: string, src: Y.Map<unknown> | undefined, now: number) {
  const t = new Y.Map<unknown>()
  t.set('kind', kind)
  const fallback: Record<string, unknown> = { createdAt: now, createdBy: 'system' }
  for (const k of ['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy', 'mergedInto']) {
    const v = src?.get(k) ?? fallback[k]
    if (v !== undefined) t.set(k, v)
  }
  return t
}

const stampOf = (m: Y.Map<unknown> | undefined, now: number): Stamp => ({
  at: (m?.get('updatedAt') as number) ?? (m?.get('createdAt') as number) ?? now,
  by: (m?.get('updatedBy') as string) ?? (m?.get('createdBy') as string) ?? 'system',
})

export function setProps(t: YThing, props: Y.Map<unknown>[]) {
  const pm = new Y.Map<Y.Map<unknown>>()
  t.set('props', pm)
  props.forEach((p, i) => pm.set(`m3-${i}`, p))
}

/** Default categories are created once; a deleted one stays deleted. */
export const needsDefaults = (doc: Y.Doc) => DEFAULT_CATEGORIES.some((c) => !getRoots(doc).things.has(c.id))

export function ensureDefaults(doc: Y.Doc) {
  const { things } = getRoots(doc)
  const now = Date.now()
  const missing = DEFAULT_CATEGORIES.filter((c) => !things.has(c.id))
  if (!missing.length) return
  doc.transact(() => {
    missing.forEach((c) => {
      const t = newThing(KIND.category, undefined, now)
      const s = { at: now, by: 'system' }
      const props = [newProp('label', c.label, 0, s), newProp('color', c.color, 1, s), newProp('order', String(100 + DEFAULT_CATEGORIES.indexOf(c)), 2, s)]
      if (c.vcard) props.push(newProp('vcard', c.vcard, 3, s))
      props.push(newProp('directed', c.directed ? '1' : '0', 4, s), newProp('fromKinds', c.from.join(','), 5, s), newProp('toKinds', (c.to ?? c.from).join(','), 6, s))
      for (const key of ['labelPast', 'reverse'] as const) if (c[key]) props.push(newProp(key, c[key], props.length, s))
      props.push(newProp('categoryType', c.type ?? 'none', props.length, s))
      setProps(t, props)
      things.set(c.id, t)
    })
  }, ORIGIN)
}

/**
 * Convert v2 data (persons/connections/categories maps) to v3 things. Safe to run any number of
 * times: only entries that have no thing yet are converted. The decision does NOT depend on
 * meta.schemaVersion, because older app versions still open somewhere reset that number.
 */
export function needsMigration(doc: Y.Doc) {
  const { things } = getRoots(doc)
  const connections = doc.getMap<Y.Map<unknown>>('connections')
  return (
    [...doc.getMap('categories').keys()].some((id) => !things.has(id)) ||
    [...doc.getMap('persons').keys()].some((id) => !things.has(id)) ||
    [...connections.entries()].some(([cid, c]) =>
      [...((c.get('relations') as Y.Map<unknown> | undefined)?.keys() ?? [])].some((rid) => !things.has(`m3-${cid}-${rid}`)),
    )
  )
}

export function migrate(doc: Y.Doc): boolean {
  const { meta, things } = getRoots(doc)
  const persons = doc.getMap<Y.Map<unknown>>('persons')
  const connections = doc.getMap<Y.Map<unknown>>('connections')
  const categories = doc.getMap<Y.Map<unknown>>('categories')
  const now = Date.now()
  if (!needsMigration(doc)) {
    if (meta.get('schemaVersion') !== SCHEMA_VERSION) doc.transact(() => meta.set('schemaVersion', SCHEMA_VERSION), ORIGIN)
    ensureDefaults(doc)
    return false
  }

  doc.transact(() => {
    // categories
    for (const [id, c] of categories) {
      if (things.has(id)) continue
      const t = newThing(KIND.category, c, now)
      if (c.get('deletedAt')) t.set('deletedAt', c.get('deletedAt'))
      const s = stampOf(c, now)
      const props = [newProp('label', String(c.get('label') ?? id), 0, s), newProp('color', String(c.get('color') ?? '#64748b'), 1, s)]
      if (c.get('vcard')) props.push(newProp('vcard', String(c.get('vcard')), 2, s))
      props.push(newProp('target', 'person', 3, s))
      setProps(t, props)
      things.set(id, t)
    }

    // persons
    for (const [id, p] of persons) {
      if (things.has(id)) continue
      const t = newThing(KIND.person, p, now)
      const s = stampOf(p, now)
      const props: Y.Map<unknown>[] = []
      const entries = (p.get('entries') as Y.Map<Y.Map<unknown>> | undefined)?.values() ?? []
      for (const e of [...entries].sort((a, b) => ((a.get('order') as number) ?? 0) - ((b.get('order') as number) ?? 0))) {
        let key = String(e.get('field') ?? '')
        const value = String(e.get('value') ?? '')
        if (!key || !value.trim()) continue
        const type = e.get('type') as string | undefined
        let label = type ? (TYPE_LABELS[type] ?? type) : undefined
        if (key === 'bday') {
          key = 'date'
          label = 'Geburtstag'
        }
        props.push(newProp(key, value, props.length, s, { label, comment: e.get('comment') as string | undefined }))
      }
      for (const n of (p.get('notes') as Y.Map<Y.Map<unknown>> | undefined)?.values() ?? []) {
        const text = (n.get('text') as Y.Text | undefined)?.toString() ?? ''
        if (text.trim()) props.push(newProp('note', new Y.Text(text), props.length, s))
      }
      for (const tag of (p.get('tags') as Y.Map<unknown> | undefined)?.keys() ?? []) props.push(newProp('tag', tag, props.length, s))
      setProps(t, props)
      const photos = p.get('photos') as Y.Map<Y.Map<unknown>> | undefined
      if (photos?.size) {
        const pm = new Y.Map<Y.Map<unknown>>()
        t.set('photos', pm)
        for (const [pid, info] of photos) {
          const m = new Y.Map<unknown>()
          for (const [k, v] of info) m.set(k, v)
          pm.set(pid, m)
        }
      }
      if (p.get('photo')) t.set('photo', p.get('photo'))
      things.set(id, t)
    }

    // connections → one link per relation (all fields except the note are folded into the note)
    for (const [cid, c] of connections) {
      const relations = c.get('relations') as Y.Map<Y.Map<unknown>> | undefined
      for (const [rid, r] of relations ?? []) {
        const id = `m3-${cid}-${rid}`
        if (things.has(id)) continue
        const t = newThing(KIND.link, c, now)
        const deleted = (c.get('deletedAt') as number) ?? (r.get('deletedAt') as number)
        if (deleted) t.set('deletedAt', deleted)
        const s = stampOf(c, now)
        const extra = [
          r.get('start') && `Seit: ${r.get('start')}`,
          r.get('end') && `Bis: ${r.get('end')}`,
          r.get('role') && `Rolle: ${r.get('role')}`,
          r.get('place') && `Wo: ${r.get('place')}`,
        ].filter(Boolean)
        const note = [(r.get('note') as Y.Text | undefined)?.toString() ?? '', extra.join(' · ')].filter((x) => x.trim()).join('\n')
        setProps(t, [
          newProp('from', String(c.get('a')), 0, s),
          newProp('to', String(c.get('b')), 1, s),
          newProp('category', String(r.get('category') ?? 'knows'), 2, s),
          newProp('dir', String(r.get('dir') ?? 'both'), 3, s),
          newProp('note', new Y.Text(note), 4, s),
        ])
        things.set(id, t)
      }
    }

    meta.set('schemaVersion', SCHEMA_VERSION)
  }, ORIGIN)
  ensureDefaults(doc)
  return true
}

// ---------------------------------------------------------------- former user names → people

const fnv = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

/** Free-text editor names (from before people picked themselves) that have no person yet. */
function legacyNames(doc: Y.Doc) {
  const { things, meta } = getRoots(doc)
  const users = meta.get('users') as Y.Map<string> | undefined
  const names = new Set<string>()
  const add = (v: unknown) => {
    if (typeof v !== 'string' || !v || v === 'system' || things.has(v) || users?.has(v)) return
    names.add(v)
  }
  for (const [, t] of things) {
    for (const k of ['createdBy', 'updatedBy', 'deletedBy']) add(t.get(k))
    for (const [, p] of (t.get('props') as Y.Map<Y.Map<unknown>> | undefined)?.entries() ?? []) {
      for (const k of ['createdBy', 'updatedBy', 'deletedBy']) add(p.get(k))
      for (const h of (p.get('history') as Y.Array<{ by?: string }> | undefined)?.toArray() ?? []) add(h.by)
    }
    for (const [, ph] of (t.get('photos') as Y.Map<Y.Map<unknown>> | undefined)?.entries() ?? []) add(ph.get('addedBy'))
  }
  return [...names].sort()
}

export const needsLegacyUsers = (doc: Y.Doc) => legacyNames(doc).length > 0

/**
 * Every former editor name becomes a person ("Thomas" → person "Thomas"), mapped in meta.users.
 * Existing entries are not rewritten; the app resolves old names through this map. Merging such a
 * person into the real one later makes all old changes show the real person.
 */
export function ensureLegacyUsers(doc: Y.Doc) {
  const names = legacyNames(doc)
  if (!names.length) return 0
  const { things, meta } = getRoots(doc)
  const now = Date.now()
  doc.transact(() => {
    let users = meta.get('users') as Y.Map<string> | undefined
    if (!users) {
      users = new Y.Map<string>()
      meta.set('users', users)
    }
    for (const name of names) {
      const id = `user-${fnv(name)}`
      if (!things.has(id)) {
        const t = newThing(KIND.person, undefined, now)
        const s = { at: now, by: 'system' }
        setProps(t, [
          newProp('givenName', name, 0, s),
          newProp('note', new Y.Text('Automatisch angelegt aus einem früheren Benutzernamen. Gern mit der richtigen Person zusammenführen.'), 1, s),
        ])
        things.set(id, t)
      }
      users.set(name, id)
    }
  }, ORIGIN)
  return names.length
}
