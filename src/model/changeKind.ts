import type * as Y from 'yjs'
import { areaIds, givenIn, mayWrite, viewerOf } from './areas/rights'
import { areaOfEntry, intoArea, personOfClient } from './areas/route'
import { NotYours } from './areas/takeOut'
import { splitFullName } from './fullName'
import { addProp, addToArea, areasOf, areasOfEntry, EVENT_TITLE, getThing, isDeleted, kindOf, propsOf, propValue, setProp, stamp } from './ops'
import { placeAddress, placeName } from './places'
import { isType, KIND, type ThingType, type YProp, type YThing } from './schema'

/*
 * An object becomes another type: an organisation a place, a place a thing. It stays the same object, with
 * the same id, so whatever names or shows it still does. Only `kind` changes, which lies in the shell that everybody
 * with an account gets: who sees anything of an object sees its type, and there is nothing to say about areas.
 *
 * Every entry stays as it is. What the new type does not use is not shown, and there again once it is changed
 * back. Only the name goes along, as each type keeps it in another field, and the title of an event is put
 * aside (EVENT_TITLE).
 *
 * The server checks the same (src/server/scopes.ts, rule 6).
 */

type Named = { /** '' without one */ name: string; /** what says it */ entries: [string, YProp][] }
/** What an object is called as this type, and by which entries. */
function namedAs(t: YThing, kind: ThingType): Named {
  const first = (key: string) => propsOf(t, key).find(([, p]) => propValue(p).trim())
  const said = (entries: ([string, YProp] | undefined)[]): Named => {
    const there = entries.filter((e) => !!e)
    return { name: there.map(([, p]) => propValue(p).trim()).join(' '), entries: there }
  }
  if (kind === KIND.org) return said([first('name')])
  if (kind === KIND.event) return said([first('title')])
  if (kind === KIND.topic) return said([first('label')])
  if (kind === KIND.place) return said([first('name') ?? (placeName(t) ? placeAddress(t) : undefined)])
  const full = said([first('givenName'), first('additionalName'), first('familyName')])
  return full.name ? full : said([first('nickname')])
}
const fieldsFor = (kind: ThingType, name: string): { key: string; value: string }[] => {
  if (kind !== KIND.person) return [{ key: kind === KIND.event ? 'title' : kind === KIND.topic ? 'label' : 'name', value: name }]
  const given = splitFullName(name)
  // what the name does not have any more must not stay in it
  return ['givenName', 'additionalName', 'familyName'].map((key) => ({ key, value: given.find((p) => p.key === key)?.value ?? '' }))
}

/** Why something cannot become another type; undefined: it can. */
export type NoChange = 'kind' | 'part' | 'account' | 'right'
export function whyNoChange(t: YThing | undefined, user?: string): NoChange | undefined {
  if (!t?.doc || !isType(kindOf(t))) return 'kind'
  const { doc } = t, id = String(t._item?.parentSub), viewer = viewerOf(doc)
  // a street or a town is there because addresses lie in it
  if (kindOf(t) === KIND.place && propsOf(t, 'part').some(([, p]) => propValue(p))) return 'part'
  if (id === user || id === viewer?.user || areaIds(doc).some((a) => givenIn(doc, a, id))) return 'account'
  if (isDeleted(t)) return 'right'
  if (!viewer || viewer.admin) return undefined
  const areas = areasOf(t), mine = !areas.length && !!t._item && personOfClient(doc, t._item.id.client) === viewer.user
  return mine || areas.some((a) => mayWrite(doc, a)) ? undefined : 'right'
}
export const mayChangeKind = (t: YThing | undefined, user: string) => !whyNoChange(t, user)

export function changeKind(doc: Y.Doc, user: string, id: string, kind: ThingType) {
  const t = getThing(doc, id)
  if (!t || whyNoChange(t, user)) throw new NotYours('read')
  const before = kindOf(t) as ThingType
  if (before === kind) return
  const old = namedAs(t, before)
  doc.transact(() => {
    // the title of an event would be somebody's job, so it is only there while it is one
    if (before === KIND.event) moveKey(t, 'title', EVENT_TITLE)
    if (kind === KIND.event) moveKey(t, EVENT_TITLE, 'title')
    t.set('kind', kind)
    if (old.name && namedAs(t, kind).name !== old.name) nameIt(doc, user, t, fieldsFor(kind, old.name), old.entries)
    stamp(t, user)
  })
}
function moveKey(t: YThing, from: string, to: string) {
  const props = t.get('props') as Y.Map<YProp> | undefined
  // each of its copies in other areas is an entry of its own here
  for (const p of props?.values() ?? []) {
    const area = p.get('key') === from ? areaOfEntry(p) : undefined
    if (area && mayWrite(t.doc!, area)) p.set('key', to)
  }
}
/** The name in other fields, only in the areas where all of it was: nobody learns it by this who did not know it. */
function nameIt(doc: Y.Doc, user: string, t: YThing, fields: { key: string; value: string }[], from: [string, YProp][]) {
  const known = from.map(([id]) => areasOfEntry(t, id)), areas = (known[0] ?? []).filter((a) => known.every((x) => x.includes(a)) && mayWrite(doc, a))
  if (!areas.length) return
  for (const { key, value } of fields) {
    const there = propsOf(t, key)[0]
    if (there) {
      if (areasOfEntry(t, there[0]).every((a) => areas.includes(a))) setProp(doc, user, t, there[0], 'value', value)
    } else if (value) {
      const made = intoArea(doc, areas[0], () => addProp(doc, user, t, key, { value }))
      for (const a of areas.slice(1)) addToArea(doc, user, t, made, a)
    }
  }
}
