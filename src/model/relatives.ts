import { tr } from '../i18n'
import type * as Y from 'yjs'
import { categoriesOfType, datingName, makeParent, parentCategories, parentIn, parentsByChild } from './kinship'
import { addLink, collator, createThing, displayName, getThing, linkEnded, linksBetween, linksOf, categoryOf, memoDoc, setLinkCategory, UNSET_CATEGORY, val, type CategoryInfo, type Link } from './ops'
import { KIND } from './schema'
import { splitFullName } from './vcardImport'

/*
 * Adding relatives in one step (menu of a person in the family tree, children of a couple): the
 * connections that say what the new one is are made along with it.
 */

/** What someone becomes: parent of some, child of some, brother or sister, partner. */
export type Relative = { kind: 'parent'; children: string[] } | { kind: 'child'; parents: string[] } | { kind: 'sibling'; of: string } | { kind: 'partner'; of: string }

const siblingCategory = (doc: Y.Doc): CategoryInfo | undefined => categoriesOfType(doc, 'sibling')[0]
/** "ist zusammen mit" rather than "datet". */
const coupleCategory = (doc: Y.Doc): CategoryInfo | undefined => categoriesOfType(doc, 'couple').find((c) => !datingName(c.label)) ?? categoriesOfType(doc, 'couple')[0]

/** Which relatives can be added: only those a category stands for. */
export const canAdd = (doc: Y.Doc) =>
  memoDoc(doc, 'canAddRelatives', { keys: ['categoryType', 'directed', 'reverse', 'label', 'fromKinds', 'toKinds'] }, () => ({ parent: !!parentCategories(doc)[0], sibling: !!siblingCategory(doc), partner: !!coupleCategory(doc) }))

export const parentsOf = (doc: Y.Doc, id: string) => [...(memoDoc(doc, 'parentsByChild', { links: true, keys: ['categoryType', 'directed'] }, () => parentsByChild(doc)).get(id) ?? [])]

/** Connect two people with a category; a connection between them that has no kind yet becomes it. */
function connect(doc: Y.Doc, user: string, from: string, to: string, cat: CategoryInfo): string {
  const open = linksBetween(doc, from, to).find((l) => l.category === UNSET_CATEGORY)
  if (!open) return addLink(doc, user, from, to, cat.id, 'both')
  setLinkCategory(doc, user, open, cat.id)
  return open.id
}

/** `parent` becomes a parent of `child`, if it isn't one already. */
export function addParent(doc: Y.Doc, user: string, parent: string, child: string): string {
  const between = linksBetween(doc, parent, child)
  const known = between.find((l) => parentIn(doc, l) === parent)
  if (known) return known.id
  const cat = parentCategories(doc)[0]
  if (!cat || parent === child) return ''
  const open = between.find((l) => l.category === UNSET_CATEGORY)
  if (open) {
    makeParent(doc, user, open, parent, cat)
    return open.id
  }
  return cat.type === 'child' ? addLink(doc, user, child, parent, cat.id, 'ab') : addLink(doc, user, parent, child, cat.id, 'ab')
}

/** Who a relative is about. */
export const aboutOf = (r: Relative) => (r.kind === 'parent' ? r.children : r.kind === 'child' ? r.parents : [r.of])

/** Make someone (an id, or a new person with this name) a relative; `link`: their first new connection. */
export function addRelative(doc: Y.Doc, user: string, r: Relative, who: { id: string } | { name: string }): { id: string; link: string } {
  let id = '', link = ''
  doc.transact(() => {
    id = 'id' in who ? who.id : createThing(doc, user, KIND.person, who.name.trim() ? splitFullName(who.name) : [])
    const links: string[] = []
    if (r.kind === 'parent') for (const c of r.children) links.push(addParent(doc, user, id, c))
    if (r.kind === 'child') for (const p of r.parents) links.push(addParent(doc, user, p, id))
    const cat = r.kind === 'sibling' ? siblingCategory(doc) : r.kind === 'partner' ? coupleCategory(doc) : undefined
    if ((r.kind === 'sibling' || r.kind === 'partner') && cat) links.push(connect(doc, user, r.of, id, cat))
    link = links.find(Boolean) ?? ''
  })
  return { id, link }
}

const others = (links: Link[], id: string) => [...new Set(links.map((l) => (l.from === id ? l.to : l.from)))]
const linksOfType = (doc: Y.Doc, id: string, type: string) => linksOf(doc, id).filter((l) => categoryOf(doc, l.category).type === type)

/** Everyone someone is or was a couple with, current ones first. */
export const partnersOf = (doc: Y.Doc, id: string) => others(linksOfType(doc, id, 'couple').sort((a, b) => Number(linkEnded(a)) - Number(linkEnded(b))), id)
/** Only the current ones. */
export const partnersNow = (doc: Y.Doc, id: string) => others(linksOfType(doc, id, 'couple').filter((l) => !linkEnded(l)), id)

export const childrenOf = (doc: Y.Doc, id: string) => [...parentsByChild(doc)].flatMap(([child, parents]) => (parents.has(id) ? [child] : []))

/** Everyone with at least one parent in common, or entered as brother or sister. */
export const siblingsOf = (doc: Y.Doc, id: string) => {
  const all = new Set([id, ...parentsOf(doc, id).flatMap((p) => childrenOf(doc, p))])
  // entered ones have the same brothers and sisters
  const entered = new Set([id])
  for (const x of entered) for (const o of others(linksOfType(doc, x, 'sibling'), x)) entered.add(o)
  return [...new Set([...all, ...entered])].filter((x) => x !== id)
}

/** Children of two people: those they have together, and those only one of them is entered for. */
export function childrenOfPair(doc: Y.Doc, a: string, b: string): { shared: string[]; only: { child: string; parent: string }[] } {
  const shared: string[] = []
  const only: { child: string; parent: string }[] = []
  for (const [child, parents] of parentsByChild(doc)) {
    if (child === a || child === b) continue
    if (parents.has(a) && parents.has(b)) shared.push(child)
    // someone with two parents already has nobody missing
    else if (parents.size < 2 && (parents.has(a) || parents.has(b))) only.push({ child, parent: parents.has(a) ? a : b })
  }
  const by = (x: string, y: string) => collator.compare(displayName(getThing(doc, x)), displayName(getThing(doc, y)))
  return { shared: shared.sort(by), only: only.sort((x, y) => by(x.child, y.child)) }
}

/** First name, or whatever there is. */
export const shortName = (doc: Y.Doc, id: string) => val(getThing(doc, id), 'givenName').trim() || displayName(getThing(doc, id))
/** "Anna, Ben und Clara" */
export const nameList = (doc: Y.Doc, ids: string[]) => ids.map((id) => shortName(doc, id)).join(', ').replace(/, ([^,]*)$/, `${tr('common.and')}$1`)
