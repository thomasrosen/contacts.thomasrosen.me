import type * as Y from 'yjs'
import { knownIn } from '../i18n'
import { FIRST_LOCALE } from '../i18n/locale'
import { collator, forgetLabel, getThing, kindOf, liveLinks, liveThings, memoDoc, propsOf, propValue, rememberLabel, setProp, storedLabels } from './ops'
import { KIND, type YThing } from './schema'

/*
 * The labels people typed themselves: of a phone number ("Büro 2"), a date, a nickname, an address of an
 * organisation, and what one person is to another on their connection. What addresses are to people and the
 * roles in organisations have lists of their own (places.ts, roles.ts); those the app came with are not here.
 */

type Use = { thing: string; propId: string; /** where the label is */ field: 'label' | 'value' }
export type OwnLabel = { name: string; uses: Use[] }

const KEYS = ['tel', 'email', 'url', 'date', 'nickname', 'adr']

export const ownLabels = (doc: Y.Doc): OwnLabel[] =>
  memoDoc(doc, 'ownLabels', { links: true, keys: [...KEYS, 'role'] }, () => {
    const out = new Map<string, OwnLabel>()
    const add = (label: string, use: Use) => {
      const name = label.trim(), key = name.toLowerCase()
      if (!name || knownIn(name, FIRST_LOCALE)) return
      const there = out.get(key)
      if (there) there.uses.push(use)
      else out.set(key, { name, uses: [use] })
    }
    const from = (id: string, t: YThing, keys: string[]) => {
      for (const key of keys) for (const [propId, p] of propsOf(t, key)) add(String(p.get('label') ?? ''), { thing: id, propId, field: 'label' })
    }
    for (const [id, t] of liveThings(doc, KIND.person)) from(id, t, KEYS.filter((k) => k !== 'adr'))
    for (const [id, t] of liveThings(doc, KIND.org)) from(id, t, KEYS)
    for (const l of liveLinks(doc)) {
      const kinds = [l.from, l.to].map((id) => kindOf(getThing(doc, id)))
      if (kinds[0] === kinds[1]) for (const [propId, p] of propsOf(l.t, 'role')) add(propValue(p), { thing: l.id, propId, field: 'value' })
    }
    return [...out.values()].sort((a, b) => collator.compare(a.name, b.name))
  })

/** Renames a label everywhere, also where it is suggested. */
export function renameOwnLabel(doc: Y.Doc, user: string, l: OwnLabel, to: string) {
  if (!to.trim()) return
  doc.transact(() => {
    for (const u of l.uses) setProp(doc, user, getThing(doc, u.thing)!, u.propId, u.field, to)
    for (const key of KEYS)
      if (storedLabels(doc, key).includes(l.name)) {
        forgetLabel(doc, key, l.name)
        rememberLabel(doc, key, to)
      }
  })
}
