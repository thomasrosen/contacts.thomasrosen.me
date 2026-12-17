import * as Y from 'yjs'
import { ADR_EXTRA_KEYS, extraOf } from './address'
import type { HistoryItem, YProp } from './schema'

/**
 * Concurrent edits of a plain field (value, label, comment, address part): Yjs keeps one value
 * (the same one on every device) and drops the other. This keeps the dropped value: it goes into
 * the field's history, marked as overwritten, so nothing typed is lost.
 *
 * How a loser is recognised: each write of a map key is an item whose `origin` is the item it
 * replaced. A deleted item that no later item names as its origin was never replaced on purpose:
 * a concurrent write won over it. Of an offline series of edits only the last one qualifies, so
 * one entry per conflict. Content of deleted items is only readable until the end of the
 * transaction, hence `afterTransaction`.
 *
 * Several devices can notice the same conflict. The entry carries the dropped item's id, it is
 * written after a random short delay and only if no device wrote it yet, and the history shows it once.
 */

const WATCHED = new Set<string>(['value', 'label', 'comment', 'approx', ...ADR_EXTRA_KEYS])
/** how far to walk back along a key's items (offline series of edits of both sides) */
const MAX_WALK = 400
/** spread out, so the first device's entry usually reaches the others before they write theirs */
const writeDelay = () => 1000 + Math.random() * 3000

const idKey = (id: Y.ID) => `${id.client}:${id.clock}`

type Found = {
  prop: YProp
  field: string
  value: string
  id: string
  at: number
  /** who typed the dropped value, if this transaction shows it */
  by?: string
  /** the value that won, and who wrote it (the stamp `updatedBy` is resolved separately and may name the other one) */
  winner?: string
  winnerBy?: string
}

/**
 * Who wrote what, from the `updatedBy` writes visible in this transaction: client id → person.
 * Also the item `updatedBy` currently comes from.
 */
function stampAuthors(prop: Y.Map<unknown>) {
  const byClient = new Map<number, string>()
  const byId = new Map<string, string>()
  const current = prop._map.get('updatedBy')
  let item: Y.Item | null = current ?? null
  for (let steps = 0; item && steps < MAX_WALK; steps++, item = item.left) {
    if (!(item.content instanceof Y.ContentAny)) continue
    const content = item.content.getContent()
    const v = content[content.length - 1]
    if (typeof v !== 'string') continue
    if (!byClient.has(item.id.client)) byClient.set(item.id.client, v)
    byId.set(idKey(Y.createID(item.id.client, item.id.clock + item.length - 1)), v)
  }
  return { byClient, byId, current }
}

/** Plain-string values that lost a concurrent write in this transaction. */
export function findConflicts(tr: Y.Transaction): Found[] {
  const out: Found[] = []
  for (const [type, keys] of tr.changed) {
    if (!(type instanceof Y.Map) || !isProp(type)) continue
    for (const field of keys) {
      if (field === null || !WATCHED.has(field)) continue
      const current = type._map.get(field)
      if (!current) continue
      const replaced = new Set<string>()
      let item: Y.Item | null = current
      for (let steps = 0; item && steps < MAX_WALK; steps++, item = item.left) {
        if (item.origin) replaced.add(idKey(item.origin))
        if (item === current || !item.deleted) continue
        // content of items deleted in earlier transactions is gone (ContentDeleted)
        if (!(item.content instanceof Y.ContentAny)) continue
        const touched = Y.isDeleted(tr.deleteSet, item.id)
        const inserted = item.id.clock >= (tr.beforeState.get(item.id.client) ?? 0)
        if (!touched && !inserted) continue
        const content = item.content.getContent()
        // a merged run of writes by one client: only its last write can be the dropped value
        const lastId = Y.createID(item.id.client, item.id.clock + item.length - 1)
        if (replaced.has(idKey(lastId))) continue
        const value = content[content.length - 1]
        if (typeof value !== 'string') continue
        const winner = current.content instanceof Y.ContentAny ? current.content.getContent()[0] : undefined
        if (value === winner) continue
        const authors = stampAuthors(type)
        // the stamp is only written when the person changes: if the loser's stamp is the current
        // one, the winner kept the stamp from before, i.e. the one the loser's replaced
        const stampOrigin = authors.current?.origin
        const winnerBy =
          authors.byClient.get(current.id.client) ??
          (authors.current?.id.client === item.id.client && stampOrigin ? authors.byId.get(idKey(stampOrigin)) : undefined)
        out.push({
          prop: type as YProp,
          field,
          value,
          id: idKey(lastId),
          at: Date.now(),
          // likewise: a loser who was the last editor already wrote no stamp, it is the one the winner's replaced
          by:
            authors.byClient.get(item.id.client) ??
            (authors.current?.id.client === current.id.client && stampOrigin ? authors.byId.get(idKey(stampOrigin)) : undefined),
          winner: typeof winner === 'string' ? winner : undefined,
          winnerBy,
        })
      }
    }
  }
  return out
}

/** a prop: a Y.Map that sits in a thing's `props` map */
function isProp(m: Y.Map<unknown>) {
  const parent = m._item?.parent
  return parent instanceof Y.Map && parent._item?.parentSub === 'props'
}

/** history entries of a prop that record a dropped concurrent value */
export function conflictIds(p: YProp) {
  const h = p.get('history') as Y.Array<HistoryItem> | undefined
  const ids = new Set<string>()
  if (h) for (const e of h) if (e.conflict) ids.add(e.conflict)
  return ids
}

function record(doc: Y.Doc, found: Found[]) {
  doc.transact(() => {
    for (const f of found) {
      const p = f.prop
      if (p._item?.deleted || conflictIds(p).has(f.id)) continue
      const current = (field: string) => {
        const v = p.get(field)
        return typeof v === 'string' ? v : v instanceof Y.Text ? v.toString() : undefined
      }
      const extra = extraOf(p)
      if ((ADR_EXTRA_KEYS as readonly string[]).includes(f.field)) extra[f.field] = f.value
      const entry: HistoryItem = {
        value: f.field === 'value' ? f.value : (current('value') ?? ''),
        label: f.field === 'label' ? f.value : current('label'),
        comment: f.field === 'comment' ? f.value : current('comment'),
        at: f.at,
        by: f.by,
        conflict: f.id,
        field: f.field,
        ...(Object.keys(extra).length ? { extra } : {}),
      }
      for (const k of Object.keys(entry) as (keyof HistoryItem)[]) if (entry[k] === undefined) delete entry[k]
      let h = p.get('history') as Y.Array<HistoryItem> | undefined
      if (!h) {
        h = new Y.Array<HistoryItem>()
        p.set('history', h)
      }
      h.push([entry])
      // "changed by" should name whoever wrote the value that stayed
      if (f.winnerBy && current(f.field) === f.winner && p.get('updatedBy') !== f.winnerBy) p.set('updatedBy', f.winnerBy)
    }
  }, 'conflict')
}

/** Watch a document for dropped concurrent values (from other devices) and keep them. Returns a stop function. */
export function keepConflictLosers(doc: Y.Doc, delay = writeDelay, unsureExtra = 3000) {
  let queue: Found[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const onTransaction = (tr: Y.Transaction) => {
    if (tr.local) return
    const found = findConflicts(tr)
    if (!found.length) return
    queue.push(...found)
    // a device that cannot tell who typed the dropped value waits longer: one that can usually writes first
    if (timer === undefined)
      timer = setTimeout(() => {
        timer = undefined
        const batch = queue
        queue = []
        record(doc, batch)
      }, delay() + (found.some((f) => !f.by) ? unsureExtra : 0))
  }
  doc.on('afterTransaction', onTransaction)
  return () => {
    doc.off('afterTransaction', onTransaction)
    if (timer !== undefined) clearTimeout(timer)
  }
}
