import { entriesIn, everything, filesToGo, refusesAll, targetsOf, whoSees, type AllWay } from '../../model/areas/all'
import { AREA_COLORS, areaInfo, areasIn, changeArea, createArea, ownerOf, setMember, type AreaInfo } from '../../model/areas/list'
import { areaIds, mayWrite } from '../../model/areas/rights'
import { workingAreas } from '../../model/areas/route'
import { MAIN, RIGHTS } from '../../model/areas/scope'
import { addThingToArea, addToArea, areasOf, areasOfEntry, areasOfName, getThing, kindOf, mayLeaveArea, linksInto, linksLeaving, mayThingLeaveArea, onlyIn, propById, propsOf, takeOutOfArea, takeOutWithLinks, takeThingOutOfArea, type Link } from '../../model/ops'
import { KIND } from '../../model/schema'
import { mayChangeFile, mayTakeFileOut } from '../../model/areas/files'
import { areasOfFile, type Media } from '../../model/media'
import { nameOf, ref, sentence } from '../describe'
import { areaOfMedia, type Permission } from '../permissions'
import { action, ApiError, areaOf, bad, media, mediaName, need, thing, type Context } from '../run'
import { id, list, maybe, object, oneOf, text, yes } from '../schema'

/*
 * Areas: who sees what. Everything that is entered lies in an area, and a key sees and does what its person
 * may in each (help document "areas"). Here: which areas there are, new ones, and who is in them with which role.
 */

const kindOfArea = (c: Context, a: AreaInfo) => (a.id === MAIN ? 'first' : ownerOf(a.id) === c.user ? 'own' : 'other')
const told = (c: Context, a: AreaInfo) => ({
  id: a.id,
  // one without a name is shown in the app with the names of who moderates or edits it: they are among the members
  ...(a.name ? { name: a.name } : {}),
  ...(Object.keys(a.names).length > 1 ? { names: a.names } : {}),
  kind: kindOfArea(c, a),
  color: a.color,
  yourRole: a.right,
  ...(workingAreas(c.doc).includes(a.id) ? { newEntriesGoHere: true } : {}),
  members: a.members.map((m) => ({ ...ref(c, m.person), role: m.right })),
})
const area = (c: Context, x: string, moderating = false): AreaInfo => {
  if (!areaIds(c.doc).includes(x)) throw new ApiError('missing', `No area with id "${x}" that you are in. list_areas gives all of them.`)
  const a = areaInfo(c.doc, x)
  if (moderating && a.right !== 'moderate') throw new ApiError('permission', `Only who moderates the area can change it or who is in it. Your role there: ${a.right ?? 'none'}.`)
  return a
}
const person = (c: Context, x: string) => {
  if (kindOf(getThing(c.doc, x)) !== KIND.person) throw new ApiError('missing', `No person with id "${x}". Search for them first.`)
  return x
}
const LANGUAGE = String.raw`^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`
const color = (about: string) => maybe(text(`${about} As "#rrggbb". The usual ones: ${AREA_COLORS.join(', ')}.`, { pattern: '^#[0-9a-fA-F]{6}$', maxLength: 7 }))
const language = maybe(text('The language "name" is in, as a code such as "de-DE" or "en-GB". Left out: German for a new area, else as it was.', { pattern: LANGUAGE, maxLength: 35 }))
const names = maybe(list(object({ language: text('Language code such as "en-GB" or "de-DE".', { pattern: LANGUAGE, maxLength: 35 }), text: text('The name in it.', { minLength: 1, maxLength: 60 }) }), 'What it is called in other languages. Shown like that to those who use the app in that language.', 20))
/** A name with its other languages, as the model takes it. */
const named = (name: string, lang: string, more: { language: string; text: string }[]) => ({ names: { [lang]: name, ...Object.fromEntries(more.filter((x) => x.language !== lang).map((x) => [x.language, x.text])) }, lang })
/** An area needs somebody who moderates it. */
const give = (c: Context, a: AreaInfo, who: string, role: (typeof RIGHTS)[number] | undefined) => {
  try {
    setMember(c.doc, a.id, who, role)
  } catch {
    throw bad(`${nameOf(c, who)} is the only one who moderates this area. Make somebody else a moderator first.`)
  }
}

/** One entry of a thing, by its id. */
const entry = (c: Context, of: string, x: string) => {
  const t = getThing(c.doc, of)!
  if (!propById(t, x) || propById(t, x)!.get('deletedAt')) throw new ApiError('missing', `${nameOf(c, of)} has no field with id "${x}". get_areas_of lists the fields with their ids.`)
  return x
}
const inAreas = (c: Context, of: string) => {
  const t = getThing(c.doc, of)!
  return { ...ref(c, of), areas: areasOf(t), fields: propsOf(t).map(([x, p]) => ({ id: x, key: String(p.get('key') ?? ''), areas: areasOfEntry(t, x) })) }
}
/** A photo or file is in its areas as a whole. */
const fileInAreas = (c: Context, m: Media) => ({ id: m.id, name: mediaName(m), areas: areasOfFile(m).filter((a) => areaIds(c.doc).includes(a)) })
/** The photo or file an id is of, if it is of none of the address book. */
const fileOf = async (c: Context, x: string, verb: 'read' | 'write' | 'delete', field?: string): Promise<Media | undefined> => {
  if (getThing(c.doc, x)) return undefined
  const m = await media(c, x, verb).catch(() => undefined)
  if (m && field) throw bad('Photos and files have no fields: they are in their areas as a whole.')
  return m
}
const CAN_ONLY_READ = 'You can read this photo or file, not change it: for that you need to write in one of its areas.'
/** The connections that go along with somebody: only with a key that may change connections. */
const alongWith = (c: Context, links: () => Link[]) => (c.may('links.read') && c.may('links.write') ? links() : [])
const saidOf = (c: Context, links: Link[]) => (links.length ? { connections: links.map((l) => ({ id: l.id, says: sentence(c, l) })) } : {})

/** What is to leave an area, once it is sure that it can. */
function leaving(c: Context, i: { id: string; area: string; field?: string }) {
  const t = thing(c, i.id, 'write'), a = area(c, i.area), field = i.field && entry(c, i.id, i.field)
  const areas = field ? areasOfEntry(t, field) : areasOf(t)
  if (!areas.includes(a.id)) throw new ApiError('missing', `That is not in the area ${a.name ? `"${a.name}"` : a.id}.`)
  if (areas.length < 2 || (!field && areasOfName(t).every((x) => x === a.id))) throw bad('It is in no other area that you are in. Taking it out of its only area would delete it: use the action that removes or deletes it.')
  if (field ? !mayLeaveArea(t, field, a.id) : !mayThingLeaveArea(t, a.id)) throw new ApiError('permission', 'You can only take out what you entered yourself, or everything where you moderate the area. get_help, topic "areas", says who can do what.')
  return { t, a }
}

/** The same for a photo or file; undefined: the id is not of one. */
async function fileLeaving(c: Context, i: { id: string; area: string; field?: string }) {
  const m = await fileOf(c, i.id, 'delete', i.field)
  if (!m) return undefined
  const a = area(c, i.area)
  if (!areasOfFile(m).includes(a.id)) throw new ApiError('missing', `That is not in the area ${a.name ? `"${a.name}"` : a.id}.`)
  if (areasOfFile(m).length < 2) throw bad('It is in no other area. Taking it out of its only area would delete it: use the action that deletes it.')
  if (!mayChangeFile(c.doc, m)) throw new ApiError('permission', CAN_ONLY_READ)
  if (!mayTakeFileOut(c.doc, m, a.id)) throw new ApiError('permission', 'You can only take out a photo or file that you added yourself, or any where you moderate the area. get_help, topic "areas", says who can do what.')
  return { m, a }
}

/** Everything of an area at once (src/model/areas/all.ts): who may, and what goes. */
async function allOf(c: Context, way: AllWay, from: string, to: string) {
  const a = area(c, from), b = area(c, to), no = refusesAll(c.doc, way, a.id)
  if (no === 'stays') throw bad('The first area and somebody\'s own always stay. move_all_to_area empties them.')
  if (no) throw new ApiError('permission', `Your role in the area everything is in is not enough: ${a.right ?? 'none'}.`)
  if (a.id === b.id) throw bad('These are the same area.')
  if (!targetsOf(c.doc, a.id).includes(b.id)) throw new ApiError('permission', `You can only read in the area it is to go to. Your role there: ${b.right ?? 'none'}.`)
  // all of it or nothing: the key has to be allowed to change every kind of thing that is in there
  const things = entriesIn(c.doc, a.id, way !== 'share'), files = await c.library.all(), go = filesToGo(c.doc, files, way, a.id, b.id)
  need(c, ...new Set([...things.map(([, t]): Permission => `${areaOf(t)}.write`), ...go.map(([m]): Permission => `${areaOfMedia(m)}.write`)]))
  return { a, b, things: things.length, files, go: go.length }
}
const called = (a: AreaInfo) => (a.name ? `"${a.name}"` : a.id)
async function whatHappens(c: Context, way: AllWay, from: string, to: string) {
  const { a, b, things, go } = await allOf(c, way, from, to), { more, less } = whoSees(c.doc, way, a.id, b.id), names = (ids: string[]) => ids.map((x) => nameOf(c, x)).join(', ')
  return `${way === 'delete' ? `Deletes the area ${called(a)} for good, after moving` : 'Moves'} everything in ${way === 'delete' ? 'it' : `the area ${called(a)}`} to ${called(b)}: ${things} entries (people, connections, events and more), ${go} photos and files.${more.length ? ` They see it then: ${names(more)}.` : ''}${less.length ? ` They no longer do, except in other areas of theirs: ${names(less)}.` : ''}${way === 'move' && a.id === MAIN ? ' Contacts and calendar on an iPhone only show what is in this area and are empty then.' : ''}`
}
async function all(c: Context, way: AllWay, from: string, to: string) {
  const { a, b, things, files, go } = await allOf(c, way, from, to)
  await everything(c.doc, c.user, way, a.id, b.id, files, (x, patch) => c.library.change(x, patch))
  return { [{ share: 'added', move: 'moved', delete: 'moved' }[way]]: { entries: things, files: go }, ...(way === 'delete' ? { deleted: a.id } : {}), to: told(c, areaInfo(c.doc, b.id)) }
}

export const areas = [
  action({
    name: 'list_areas',
    title: 'api.list-areas',
    about: 'The areas you are in: everything that is entered lies in an area, and only the people in it see it. Says your role in each (read, write, moderate), who else is in it, and where what you add goes. One without a name is called after the first names of everybody who moderates or edits it ("Anna und Max"). What the roles can: get_help, topic "areas".',
    effect: 'read',
    needs: ['areas.read'],
    input: object({}),
    run: (c) => ({ areas: areasIn(c.doc).map((a) => told(c, a)) }),
  }),
  action({
    name: 'create_area',
    title: 'api.create-area',
    about: 'Makes a new area. You moderate it and are the only one in it until you add others with set_area_member.',
    effect: 'add',
    needs: ['areas.write', 'areas.read'],
    input: object({ name: text('What it is called, like "Family".', { minLength: 1, maxLength: 60 }), language, names, color: color('Its colour. Left out: one that is used least.') }),
    run: (c, i) => {
      if (!i.name.trim()) throw bad('An area needs a name')
      return { created: told(c, areaInfo(c.doc, createArea(c.doc, c.user, { ...named(i.name, i.language ?? 'de-DE', i.names ?? []), color: i.color }))) }
    },
  }),
  action({
    name: 'change_area',
    title: 'api.change-area',
    about: 'Changes the name, what it is called in other languages, or the colour of an area you moderate.',
    effect: 'change',
    needs: ['areas.write', 'areas.read'],
    input: object({ id: id('Id of the area, from list_areas.'), name: maybe(text('Its new name. Without "names", what it was called in other languages goes.', { maxLength: 60 })), language, names, color: color('Its new colour.') }),
    run: (c, i) => {
      const a = area(c, i.id, true), lang = i.language ?? Object.keys(a.names)[0] ?? 'de-DE'
      // other languages alone are added to those that are there; a new name starts anew
      const name = i.name ?? a.name, before = i.name === undefined ? Object.entries(a.names).map(([language, text]) => ({ language, text })) : []
      const called = i.name === undefined && !i.names && !i.language ? {} : name.trim() ? named(name, lang, [...before, ...(i.names ?? [])]) : { name: '' }
      changeArea(c.doc, a.id, { ...called, color: i.color })
      return { changed: told(c, areaInfo(c.doc, a.id)) }
    },
  }),
  action({
    name: 'set_area_member',
    title: 'api.set-area-member',
    about: 'Lets a person into an area you moderate, or changes their role: "read" sees everything in it, "write" also adds and changes and takes out what they entered themselves, "moderate" also takes out what others entered and decides who is in it. They see everything in the area from then on, without having to agree: only do this when the person who uses the address book asked for exactly that.',
    effect: 'change',
    needs: ['areas.write', 'areas.read'],
    input: object({ id: id('Id of the area, from list_areas.'), person: id('Id of the person.'), role: oneOf(RIGHTS, 'What they may do in it.') }),
    run: (c, i) => {
      const a = area(c, i.id, true)
      give(c, a, person(c, i.person), i.role)
      return { changed: told(c, areaInfo(c.doc, a.id)) }
    },
  }),
  action({
    name: 'remove_area_member',
    title: 'api.remove-area-member',
    about: 'Takes a person out of an area you moderate. They no longer get what is in it; what their devices have loaded already stays there until those load anew.',
    effect: 'danger',
    needs: ['areas.delete', 'areas.read'],
    input: object({ id: id('Id of the area, from list_areas.'), person: id('Id of the person.') }),
    preview: (c, i) => {
      const a = area(c, i.id, true)
      if (!a.members.some((m) => m.person === i.person)) throw new ApiError('missing', `${nameOf(c, i.person)} is not in this area.`)
      return `Takes ${nameOf(c, i.person)} out of the area ${a.name ? `"${a.name}"` : a.id}: they no longer see what is in it`
    },
    run: (c, i) => {
      const a = area(c, i.id, true)
      give(c, a, i.person, undefined)
      return { removed: ref(c, i.person), from: told(c, areaInfo(c.doc, a.id)) }
    },
  }),
  action({
    name: 'get_areas_of',
    title: 'api.get-areas-of',
    about: 'The areas a person, organisation, connection, event, place or fact is in, and for each of its fields (name, phone number, date, …) the areas that field is in. For a photo or file: the areas it is in as a whole. Only the people of an area see what is in it. Areas you are not in are not listed.',
    effect: 'read',
    needs: ['areas.read'],
    input: object({ id: id('Id of the entry, photo or file.') }),
    run: async (c, i) => {
      const m = await fileOf(c, i.id, 'read')
      return m ? fileInAreas(c, m) : (thing(c, i.id, 'read'), inAreas(c, i.id))
    },
  }),
  action({
    name: 'add_to_area',
    title: 'api.add-to-area',
    about: 'Puts an entry, photo or file into a further area, so that the people of that area see it too: all its fields, or one field; a photo or file as a whole. It stays in the areas it is in. With a person or organisation go all their connections with everything that is said about them, whether or not the other end is in the area ("connections": false leaves them out; the answer lists them): whoever is not in the areas of the other end sees that there is somebody, not who. You need to write in the area. A single field of a person in an area where their name is not shows them there without a name.',
    effect: 'change',
    needs: ['areas.write', 'areas.read'],
    input: object({ id: id('Id of the entry, photo or file.'), area: id('Id of the area, from list_areas.'), field: maybe(id('Id of one field, from get_areas_of. Left out: everything that is entered about it.')), connections: maybe(yes('Whether their connections go along. Left out: yes. Without meaning for a single field.')) }),
    run: async (c, i) => {
      const m = await fileOf(c, i.id, 'write', i.field), a = area(c, i.area), readOnly = new ApiError('permission', `You can only read in this area. Your role there: ${a.right ?? 'none'}.`)
      if (m) {
        if (!mayWrite(c.doc, a.id)) throw readOnly
        if (!mayChangeFile(c.doc, m)) throw new ApiError('permission', CAN_ONLY_READ)
        return { changed: fileInAreas(c, areasOfFile(m).includes(a.id) ? m : await c.library.change(m.id, { by: c.user, areas: { add: [a.id] } })) }
      }
      const t = thing(c, i.id, 'write')
      if (!mayWrite(c.doc, a.id)) throw readOnly
      if (i.field) {
        addToArea(c.doc, c.user, t, entry(c, i.id, i.field), a.id)
        return { changed: inAreas(c, i.id) }
      }
      if (i.connections) need(c, 'links.read', 'links.write')
      const links = i.connections === false ? [] : alongWith(c, () => linksInto(c.doc, [i.id])(a.id))
      for (const x of [t, ...links.map((l) => l.t)]) addThingToArea(c.doc, c.user, x, a.id)
      return { changed: inAreas(c, i.id), ...saidOf(c, links) }
    },
  }),
  action({
    name: 'take_out_of_area',
    title: 'api.take-out-of-area',
    about: 'Takes an entry, photo or file out of one of its areas: all its fields that are there, or one field; a photo or file as a whole. The people of that area no longer see it; in its other areas it stays. What of it is in this area only stays there ("onlyThere" in the answer): put it into another area first, or remove it. The connections of a person or organisation stay as long as their other end is in the area. Works for what you entered or added yourself and where you moderate. Out of its only area nothing is taken: that is deleting it.',
    effect: 'danger',
    needs: ['areas.delete', 'areas.read'],
    input: object({ id: id('Id of the entry, photo or file.'), area: id('Id of the area, from list_areas.'), field: maybe(id('Id of one field, from get_areas_of. Left out: everything of it that is in the area.')) }),
    preview: async (c, i) => {
      const m = await fileLeaving(c, i)
      if (m) return `Takes "${mediaName(m.m)}" out of the area ${m.a.name ? `"${m.a.name}"` : m.a.id}: its people no longer see it`
      const { a } = leaving(c, i), links = i.field ? 0 : alongWith(c, () => linksLeaving(c.doc, [i.id], a.id)).length
      return `Takes ${i.field ? `a field of ${nameOf(c, i.id)}` : nameOf(c, i.id)}${links ? ` and ${links} of their connections` : ''} out of the area ${a.name ? `"${a.name}"` : a.id}: its people no longer see it`
    },
    run: async (c, i) => {
      const m = await fileLeaving(c, i)
      if (m) return { changed: fileInAreas(c, await c.library.change(m.m.id, { by: c.user, areas: { out: [m.a.id] } })) }
      const { t, a } = leaving(c, i)
      if (i.field) takeOutOfArea(c.doc, c.user, t, i.field, a.id)
      else if (c.may('links.read') && c.may('links.write')) takeOutWithLinks(c.doc, c.user, [i.id], a.id)
      else takeThingOutOfArea(c.doc, c.user, t, a.id)
      const stays = i.field ? [] : onlyIn(t, a.id)
      return { changed: inAreas(c, i.id), ...(stays.length ? { onlyThere: stays } : {}) }
    },
  }),
  action({
    name: 'add_all_to_area',
    title: 'api.add-all-to-area',
    about: 'Gives another area access to everything in an area: every entry, connection, photo and file in it is in both areas then, and the people of the other area see it. What is there already stays as it is. You need to write in both.',
    effect: 'change',
    needs: ['areas.write', 'areas.read'],
    input: object({ from: id('Id of the area everything is in now, from list_areas.'), to: id('Id of the area that gets it as well.') }),
    run: (c, i) => all(c, 'share', i.from, i.to),
  }),
  action({
    name: 'move_all_to_area',
    title: 'api.move-all-to-area',
    about: 'Moves everything in an area you moderate into another one: entries with their history, connections, photos, files and the trash. The area is empty then and stays. The people of the old area who are not in the other one no longer see it.',
    effect: 'danger',
    needs: ['areas.write', 'areas.read', 'areas.delete'],
    input: object({ from: id('Id of the area everything is in now, from list_areas.'), to: id('Id of the area it goes to.') }),
    preview: (c, i) => whatHappens(c, 'move', i.from, i.to),
    run: (c, i) => all(c, 'move', i.from, i.to),
  }),
  action({
    name: 'delete_area',
    title: 'api.delete-area',
    about: 'Deletes an area you moderate. Everything in it moves to another area first, as with move_all_to_area. This can not be undone. The first area and somebody\'s own can not be deleted, only emptied.',
    effect: 'danger',
    needs: ['areas.write', 'areas.read', 'areas.delete'],
    input: object({ id: id('Id of the area to delete, from list_areas.'), into: id('Id of the area everything goes to.') }),
    preview: (c, i) => whatHappens(c, 'delete', i.id, i.into),
    run: (c, i) => all(c, 'delete', i.id, i.into),
  }),
]
