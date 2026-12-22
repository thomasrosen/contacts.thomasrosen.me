import type * as Y from 'yjs'
import { DATE_LABELS, dateOf, kindOf, propValue, setDate, setProp } from './ops'
import { getRoots, KIND, type YProp, type YThing } from './schema'

/*
 * When a connection or an event begins and ends was stored under keys of its own (`start`, `end`).
 * Now these are dates like all others: prop `date`, the label says which one ("Beginn", "Ende").
 *
 * The entry itself is kept and only gets its new key and label, so its history, comment and ≈ stay,
 * and an edit made at the same moment on another device still lands in it. As it was before stays
 * next to it in `migrated` (not used by the app), to be able to check the conversion later.
 */

const USER = 'system'
const OLD_KEYS = ['start', 'end'] as const
type OldKey = (typeof OLD_KEYS)[number]
const isOldKey = (key: unknown): key is OldKey => OLD_KEYS.includes(key as OldKey)

/** Also deleted ones: they may be restored. */
const dated = (doc: Y.Doc) => [...getRoots(doc).things.values()].filter((t) => [KIND.link, KIND.event].includes(kindOf(t) as 'link' | 'event'))
const oldDates = (t: YThing) => [...((t.get('props') as Y.Map<YProp> | undefined)?.values() ?? [])].filter((p) => isOldKey(p.get('key')))

export const needsUniformDates = (doc: Y.Doc) => dated(doc).some((t) => oldDates(t).length > 0)

export function convertUniformDates(doc: Y.Doc) {
  doc.transact(() => {
    for (const t of dated(doc)) {
      const old = oldDates(t)
      if (!old.length) continue
      // several old entries for the same date all stay; which one counts follows the same rule as before
      const already = { start: dateOf(t, 'start'), end: dateOf(t, 'end') }
      for (const p of old) {
        const which = p.get('key') as OldKey
        const now = p.get('deletedAt') ? undefined : already[which]
        const before: Record<string, string> = { key: which, value: propValue(p) }
        for (const k of ['label', 'approx', 'comment']) if (p.get(k)) before[k] = String(p.get(k))
        p.set('migrated', before)
        p.set('key', 'date')
        p.set('label', DATE_LABELS[which])
        if (!now) continue
        // an older version of the app, still open somewhere, wrote next to the new date: the later one counts
        if (propValue(p).trim() && ((p.get('updatedAt') as number) ?? 0) > ((now[1].get('updatedAt') as number) ?? 0)) {
          setDate(doc, USER, t, which, propValue(p))
          setProp(doc, USER, t, now[0], 'approx', String(p.get('approx') ?? ''))
        }
        p.set('deletedAt', Date.now())
        p.set('deletedBy', USER)
      }
    }
  }, 'migration')
}
