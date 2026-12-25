import * as Y from 'yjs'
import { runMigrations } from '@/model/migrations'
import { addLink, addProp, createCategory, createThing, getThing, setDetail } from '@/model/ops'
import { KIND, type YThing } from '@/model/schema'

/** Who makes the changes in the tests. */
export const ME = 'ich'

/** An address book as the server makes it: empty, with everything every address book starts with. */
export async function newBook() {
  const doc = new Y.Doc()
  await runMigrations(doc)
  return doc
}

export const thing = (doc: Y.Doc, id: string): YThing => getThing(doc, id)!

/** "Anna Becker"; the id is the first name in small letters, unless it is given. */
export function person(doc: Y.Doc, name: string, id = name.split(' ')[0].toLowerCase()) {
  const [given, ...family] = name.split(' ')
  return createThing(doc, ME, KIND.person, [{ key: 'givenName', value: given }, ...(family.length ? [{ key: 'familyName', value: family.join(' ') }] : [])], id)
}

export const org = (doc: Y.Doc, name: string, id = name.toLowerCase().replaceAll(' ', '-')) => createThing(doc, ME, KIND.org, [{ key: 'name', value: name }], id)

export const date = (doc: Y.Doc, id: string, label: string, value: string) => addProp(doc, ME, thing(doc, id), 'date', { label, value })

/** Someone in an organisation, with what is known about it. */
export function membership(doc: Y.Doc, who: string, where: string, details: { role?: string; start?: string; end?: string } = {}, category = 'member-of') {
  const id = addLink(doc, ME, who, where, category, 'ab')
  for (const key of ['role', 'start', 'end'] as const) if (details[key]) setDetail(doc, ME, thing(doc, id), key, details[key])
  return id
}

export const parent = (doc: Y.Doc, of: { parent: string; child: string }) => addLink(doc, ME, of.parent, of.child, 'parent', 'ab')

/** The category for couples, which an address book does not have by itself. */
export const coupleCategory = (doc: Y.Doc) => createCategory(doc, ME, { label: 'ist zusammen mit', labelPast: 'ist Ex von', type: 'couple', fromKinds: ['person'], toKinds: ['person'] })

/** Two devices that are offline: `exchange` brings them together, as the server would. */
export function twoDevices(from: Y.Doc) {
  const copy = () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(from))
    return doc
  }
  const a = copy(), b = copy()
  const exchange = () => {
    const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
    Y.applyUpdate(b, toB)
    Y.applyUpdate(a, toA)
  }
  return { a, b, exchange }
}

/** Everything in it, to compare two of them. */
export const content = (doc: Y.Doc) => doc.getMap('things').toJSON()
