import type * as Y from 'yjs'
import { KIND, getRoots, type YThing } from './schema'
import { CATEGORY_TYPES, categoryTypeFits, kindOf, linkOf, propsOf, removeProp, setVal, val, type CategoryType, type EndKind } from './ops'

/*
 * Categories saved before they had `directed`, `fromKinds`/`toKinds` and `categoryType` get them
 * written once, so the app only reads these fields:
 * - directed: those with the old `target` "org", and those whose connections point somewhere
 *   ("ab"/"ba"), were used as directed
 * - fromKinds/toKinds from the old `target` (person ↔ person, person → org, or anything); the old
 *   field is removed (stays in the field history)
 * - categoryType from the vCard type, if it fits, else "none"
 * Runs on the server (relative imports only); safe to repeat.
 */

const USER = 'system'
const TYPE_BY_VCARD: Record<string, CategoryType> = { parent: 'parent', child: 'child', sibling: 'sibling', kin: 'relative', spouse: 'couple', sweetheart: 'couple' }

const categories = (doc: Y.Doc): [string, YThing][] => [...getRoots(doc).things.entries()].filter(([, t]) => kindOf(t) === KIND.category)
const has = (t: YThing, key: string) => propsOf(t, key).length > 0

export const needsCategoryFields = (doc: Y.Doc) =>
  categories(doc).some(([, t]) => !has(t, 'directed') || !has(t, 'fromKinds') || !has(t, 'toKinds') || !has(t, 'categoryType') || val(t, 'target'))

export function writeCategoryFields(doc: Y.Doc) {
  const cats = categories(doc).filter(([, t]) => !has(t, 'directed') || !has(t, 'fromKinds') || !has(t, 'toKinds') || !has(t, 'categoryType') || val(t, 'target'))
  if (!cats.length) return 0
  const pointing = new Set<string>()
  for (const [id, t] of getRoots(doc).things.entries()) {
    if (kindOf(t) !== KIND.link) continue
    const l = linkOf(id, t)
    if (l.dir !== 'both') pointing.add(l.category)
  }
  doc.transact(() => {
    for (const [id, t] of cats) {
      const target = val(t, 'target')
      const directed = has(t, 'directed') ? val(t, 'directed') === '1' : target === 'org' || pointing.has(id)
      if (!has(t, 'directed')) setVal(doc, USER, t, 'directed', directed ? '1' : '0')
      const from: EndKind[] = target === 'org' || target === 'person' ? ['person'] : []
      const to: EndKind[] = target === 'org' ? ['org'] : target === 'person' ? ['person'] : []
      if (!has(t, 'fromKinds')) setVal(doc, USER, t, 'fromKinds', from.join(','))
      if (!has(t, 'toKinds')) setVal(doc, USER, t, 'toKinds', (directed ? to : from).join(','))
      if (!has(t, 'categoryType')) {
        const type = TYPE_BY_VCARD[val(t, 'vcard')]
        const fromKinds = val(t, 'fromKinds'), toKinds = val(t, 'toKinds')
        const personal = (k: string) => !k || k.split(',').includes('person')
        setVal(doc, USER, t, 'categoryType', type && CATEGORY_TYPES.includes(type) && categoryTypeFits(type, directed) && personal(fromKinds) && personal(toKinds) ? type : 'none')
      }
      for (const [propId] of propsOf(t, 'target')) removeProp(doc, USER, t, propId)
    }
  })
  return cats.length
}
