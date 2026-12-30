import { AREA_COLORS, areaInfo, areasIn, changeArea, createArea, ownerOf, setMember, type AreaInfo } from '../../model/areas/list'
import { areaIds } from '../../model/areas/rights'
import { workingArea } from '../../model/areas/route'
import { MAIN, RIGHTS } from '../../model/areas/scope'
import { getThing, kindOf } from '../../model/ops'
import { KIND } from '../../model/schema'
import { nameOf, ref } from '../describe'
import { action, ApiError, bad, type Context } from '../run'
import { id, maybe, object, oneOf, text } from '../schema'

/*
 * Areas: who sees what. Everything that is entered lies in an area, and a key sees and does what its person
 * may in each (help document "areas"). Here: which areas there are, new ones, and who is in them with which role.
 */

const kindOfArea = (c: Context, a: AreaInfo) => (a.id === MAIN ? 'first' : ownerOf(a.id) === c.user ? 'own' : 'other')
const told = (c: Context, a: AreaInfo) => ({
  id: a.id,
  // the first area and one's own have no name of their own: the app has words for them
  ...(a.name ? { name: a.name } : {}),
  kind: kindOfArea(c, a),
  color: a.color,
  yourRole: a.right,
  ...(workingArea(c.doc) === a.id ? { newEntriesGoHere: true } : {}),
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
/** An area needs somebody who moderates it. */
const give = (c: Context, a: AreaInfo, who: string, role: (typeof RIGHTS)[number] | undefined) => {
  try {
    setMember(c.doc, a.id, who, role)
  } catch {
    throw bad(`${nameOf(c, who)} is the only one who moderates this area. Make somebody else a moderator first.`)
  }
}

export const areas = [
  action({
    name: 'list_areas',
    title: 'api.list-areas',
    about: 'The areas you are in: everything that is entered lies in an area, and only the people in it see it. Says your role in each (read, write, moderate), who else is in it, and where what you add goes. What the roles can: get_help, topic "areas".',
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
    input: object({ name: text('What it is called, like "Family".', { minLength: 1, maxLength: 60 }), color: maybe(oneOf(AREA_COLORS, 'Its colour. Left out: one that is used least.')) }),
    run: (c, i) => {
      if (!i.name.trim()) throw bad('An area needs a name')
      return { created: told(c, areaInfo(c.doc, createArea(c.doc, c.user, { name: i.name, color: i.color }))) }
    },
  }),
  action({
    name: 'change_area',
    title: 'api.change-area',
    about: 'Changes the name or the colour of an area you moderate.',
    effect: 'change',
    needs: ['areas.write', 'areas.read'],
    input: object({ id: id('Id of the area, from list_areas.'), name: maybe(text('Its new name.', { maxLength: 60 })), color: maybe(oneOf(AREA_COLORS, 'Its new colour.')) }),
    run: (c, i) => {
      const a = area(c, i.id, true)
      changeArea(c.doc, a.id, { name: i.name, color: i.color })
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
]
