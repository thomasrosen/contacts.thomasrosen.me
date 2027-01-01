import { createGeneration, namedGenerations } from '../../model/generations'
import { categoryMark, setEmoji, setMark } from '../../model/mark'
import { CATEGORY_TYPES, categoryTypeFits, categoryOf, createCategory, createSocialService, END_KINDS, getThing, kindOf, liveCategories, liveSocialServices, setCategoryDirected, setCategoryKinds, setCategoryReverse, setCategoryType, setVal, val } from '../../model/ops'
import { createAddressLabel, createOrgCategory, LABEL_FOR, renameOrgCategory, setLabelGuide, orgCategories, personLabels, renamePersonLabel, setLabelFront, setLabelUses, setPersonLabelType } from '../../model/places'
import { createRole, orgRoles, renameRole, setRoleType, ROLE_TYPE_GROUPS } from '../../model/roles'
import { KIND, type YThing } from '../../model/schema'
import { SYMBOLS } from '../../model/symbolNames'
import { ownLabels, renameOwnLabel } from '../../model/ownLabels'
import { nameOfWord, setTexts, textsOf } from '../../model/words'
import { filled, looks } from '../describe'
import { action, ApiError, bad, thing, type Context } from '../run'
import { id, list, maybe, object, oneOf, text, whole, yes, type Of } from '../schema'

/* The lists the address book works with: categories, roles, labels, generations, online services. */

const LISTS = { 'connection-category': KIND.category, role: KIND.role, label: KIND.orgCategory, 'address-label': KIND.addressLabel, generation: KIND.generation, 'online-service': KIND.socialService } as const
type List = keyof typeof LISTS
const ROLE_TYPES = ROLE_TYPE_GROUPS.flatMap((g) => g.items.map((x) => x.key))
const LABEL_TYPES = ['recipe', 'howto'] as const
const ADDRESS_TYPES = ['home', 'work', 'origin', 'visit', 'wish'] as const

const settings = {
  icon: maybe(text('connection-category, label, address-label: the symbol it is shown with, by its name in Material Symbols, like "restaurant", "cake" or "music_note"; "none": none. Not all are there: one that is not is answered with all names. Connections usually have only a colour.', { maxLength: 40 })),
  emoji: maybe(text('label, address-label: an emoji, shown as the symbol that says the same. Better give "icon".', { maxLength: 20 })),
  usedFor: maybe(list(oneOf(LABEL_FOR, 'what'), 'label: what it can be given to. org: organisations, place: places, task: tasks, media: photos and videos, file: documents and other files.', 6)),
  front: maybe(yes('label: photos that have it lie in front in their stack of nearly equal photos (get_stack).')),
  type: maybe(text(`What it means. connection-category: ${CATEGORY_TYPES.join(', ')}. role: ${ROLE_TYPES.join(', ')}. address-label: ${ADDRESS_TYPES.join(', ')}. label: ${LABEL_TYPES.join(', ')} (texts with it are shown as a recipe or instructions; left out: its name decides). "none": nothing special.`, { minLength: 1 })),
  url: maybe(text('online-service: address of a profile, with {username} where the name goes, like "https://www.instagram.com/{username}".', { maxLength: 500 })),
  from: maybe(whole('generation: first year of birth.', 1, 9999)),
  to: maybe(whole('generation: last year of birth.', 1, 9999)),
  color: maybe(text('connection-category, label, address-label: colour like "#2563eb"; "none" for a label: none. A label may have a symbol, a colour, both or neither.', { pattern: '^(#[0-9a-fA-F]{6}|none)$' })),
  nameWhenEnded: maybe(text('connection-category: how it reads once it is over ("war Mitglied von").')),
  directed: maybe(yes('connection-category: whether it reads differently from the other side ("ist Elternteil von").')),
  reverse: maybe(id('connection-category: id of the one it is from the other side.')),
  fromKinds: maybe(list(oneOf(END_KINDS, 'kind'), 'connection-category: what can stand first. Empty: anything.', 2)),
  toKinds: maybe(list(oneOf(END_KINDS, 'kind'), 'connection-category: what can stand second. Empty: anything.', 2)),
}
type Settings = { [K in keyof typeof settings]?: Of<(typeof settings)[K]> }
const FITS: Record<List, (keyof Settings)[]> = {
  'connection-category': ['type', 'icon', 'color', 'nameWhenEnded', 'directed', 'reverse', 'fromKinds', 'toKinds'],
  role: ['type'],
  label: ['icon', 'color', 'emoji', 'usedFor', 'front', 'type'],
  'address-label': ['icon', 'color', 'emoji', 'type'],
  generation: ['from', 'to'],
  'online-service': ['url'],
}
function fits(of: List, i: Settings) {
  const odd = (Object.keys(settings) as (keyof Settings)[]).find((k) => i[k] !== undefined && !FITS[of].includes(k))
  if (odd) throw bad(`"${odd}" does not go with ${of}`)
  const types: readonly string[] | undefined = of === 'connection-category' ? CATEGORY_TYPES : of === 'role' ? ROLE_TYPES : of === 'address-label' ? ADDRESS_TYPES : of === 'label' ? LABEL_TYPES : undefined
  if (i.type && i.type !== 'none' && !types?.includes(i.type)) throw bad(`"type" of ${of} is one of: ${types?.join(', ')}, none`)
  if (i.icon && i.icon !== 'none' && !SYMBOLS.includes(i.icon)) throw bad(`There is no symbol "${i.icon}". There are: ${SYMBOLS.join(', ')}`)
  if (i.color === 'none' && of === 'connection-category') throw bad('A connection category always has a colour')
  if (i.url && !/^https?:\/\//i.test(i.url)) throw bad('"url" must begin with https://')
  if (i.from && i.to && i.from > i.to) throw bad('"from" is after "to"')
}
const typeOf = (s: string | undefined) => (s === 'none' ? '' : s)

/** How the entries of a list are called now, to say that one is there already. */
const namesIn = (c: Context, of: List): [string, string][] =>
  of === 'connection-category' ? liveCategories(c.doc).map((x) => [x.label, x.id])
  : of === 'role' ? orgRoles(c.doc).flatMap((x) => (x.id ? [[x.label, x.id] as [string, string]] : []))
  : of === 'label' ? orgCategories(c.doc).map((x) => [x.name, x.id])
  : of === 'address-label' ? personLabels(c.doc).flatMap((x) => (x.id ? [[x.label, x.id] as [string, string]] : []))
  : of === 'generation' ? namedGenerations(c.doc).map((x) => [x.name, x.id])
  : liveSocialServices(c.doc).map((x) => [x.label, x.id])

/** What a label is shown with. The emoji first: a symbol or colour given with it counts more. */
function setLook({ doc, user }: Context, t: YThing, i: Settings) {
  if (i.emoji !== undefined) setEmoji(doc, user, t, i.emoji)
  setMark(doc, user, t, { icon: typeOf(i.icon), color: typeOf(i.color) })
}
function set(c: Context, x: string, of: List, i: Settings) {
  const { doc, user } = c, t = getThing(doc, x)!
  if (of === 'connection-category') {
    if (i.directed !== undefined) setCategoryDirected(doc, user, x, i.directed)
    const now = categoryOf(doc, x)
    if (i.fromKinds || i.toKinds) setCategoryKinds(doc, user, x, i.fromKinds ?? now.fromKinds, now.directed ? (i.toKinds ?? now.toKinds) : (i.fromKinds ?? now.fromKinds))
    if (i.type !== undefined) {
      const type = typeOf(i.type) as (typeof CATEGORY_TYPES)[number] | ''
      if (type && !categoryTypeFits(type, now.directed)) throw bad(`Type "${type}" needs a directed category`)
      setCategoryType(doc, user, x, type)
    }
    if (i.color) setVal(doc, user, t, 'color', i.color)
    if (i.icon !== undefined) setVal(doc, user, t, 'icon', typeOf(i.icon)!)
    if (i.nameWhenEnded !== undefined) setVal(doc, user, t, 'labelPast', i.nameWhenEnded.trim())
    if (i.reverse !== undefined) {
      if (i.reverse) thing(c, i.reverse, 'write', [KIND.category])
      if (!categoryOf(doc, x).directed) throw bad('Only a directed category has a reverse')
      setCategoryReverse(doc, user, x, i.reverse)
    }
  } else if (of === 'role' && i.type !== undefined) setRoleType(doc, user, val(t, 'label'), typeOf(i.type)!)
  else if (of === 'label') {
    setLook(c, t, i)
    if (i.usedFor) setLabelUses(doc, user, x, i.usedFor)
    if (i.front !== undefined) setLabelFront(doc, user, x, i.front)
    if (i.type !== undefined) setLabelGuide(doc, user, x, typeOf(i.type) as (typeof LABEL_TYPES)[number] | '')
  }
  else if (of === 'address-label') {
    const label = personLabels(doc).find((l) => l.id === x)!
    if (label.type === 'live' && i.type !== undefined) throw bad('The label of live locations keeps its type')
    setLook(c, t, i)
    if (i.type !== undefined) setPersonLabelType(doc, user, label, i.type)
  } else if (of === 'generation') {
    if (i.from) setVal(doc, user, t, 'fromYear', String(i.from))
    if (i.to) setVal(doc, user, t, 'toYear', String(i.to))
  } else if (of === 'online-service' && i.url) setVal(doc, user, t, 'url', i.url)
}
const look = (c: Context, x: string, of: List) => {
  const t = getThing(c.doc, x)
  if (of === 'connection-category') return { icon: categoryOf(c.doc, x).icon, color: categoryOf(c.doc, x).color }
  return of === 'label' || of === 'address-label' ? looks({ mark: categoryMark(x, t) }) : {}
}
const shown = (c: Context, x: string, of: List) => {
  const t = getThing(c.doc, x)
  return filled({ id: x, list: of, name: val(t, 'label'), ...look(c, x, of), usedFor: of === 'label' ? orgCategories(c.doc).find((l) => l.id === x)?.uses : undefined, front: of === 'label' ? orgCategories(c.doc).find((l) => l.id === x)?.front : undefined, url: val(t, 'url'), from: val(t, 'fromYear'), to: val(t, 'toYear'), type: val(t, 'categoryType') || val(t, 'roleType') || val(t, 'addressType') || (of === 'label' ? orgCategories(c.doc).find((l) => l.id === x)?.guide : undefined) })
}

const LIST_NAMES: Record<List, string> = { 'connection-category': 'connection category', role: 'role', label: 'label', 'address-label': 'address label', generation: 'generation', 'online-service': 'online service' }
const newEntry = object({ list: oneOf(Object.keys(LISTS) as List[], 'Which list.'), name: text('The name. A connection category reads "A <name> B": "ist verheiratet mit".', { minLength: 1, maxLength: 200 }), ...settings })
/** The name a new entry gets; says what is wrong with it, before anybody is asked about it and before it is there. */
function newName(c: Context, i: Of<typeof newEntry>): string {
  fits(i.list, i)
  const name = nameOfWord(c.doc, i.name.trim())
  if (!name) throw bad('The name is empty')
  const there = namesIn(c, i.list).find(([n]) => n.trim().toLowerCase() === name.toLowerCase())
  if (there) throw bad(`"${there[0]}" is there already (${there[1]})`)
  if (i.reverse) thing(c, i.reverse, 'write', [KIND.category])
  const type = typeOf(i.type)
  if (i.list === 'connection-category' && type && !categoryTypeFits(type as (typeof CATEGORY_TYPES)[number], !!i.directed)) throw bad(`Type "${type}" needs a directed category`)
  return name
}

export const lists = [
  action({
    name: 'create_list_entry',
    title: 'api.create-list-entry',
    about: 'Adds an entry to one of the lists: a connection category, role, label (of people, organisations, photos, files), address label, generation or online service. Look at get_options first and use what is there wherever it fits; only suggest a new one if nothing does.',
    effect: 'add',
    needs: ['lists.write', 'lists.read'],
    input: newEntry,
    preview: (c, i) => {
      const name = newName(c, i), { list: _, name: __, ...rest } = i
      const given = Object.entries({ ...rest, ...(i.list === 'label' ? { usedFor: i.usedFor ?? ['org'] } : {}), ...(i.reverse ? { reverse: val(getThing(c.doc, i.reverse), 'label') } : {}) }).filter(([, v]) => v !== undefined)
      return `Adds a new ${LIST_NAMES[i.list]} called "${name}"${given.length ? ` (${given.map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('; ')})` : ''}`
    },
    run: (c, i) => {
      const name = newName(c, i), { doc, user } = c
      const x =
        i.list === 'connection-category' ? createCategory(doc, user, { label: name, color: i.color, icon: typeOf(i.icon), labelPast: i.nameWhenEnded, directed: i.directed, reverse: i.reverse, fromKinds: i.fromKinds, toKinds: i.toKinds })
        : i.list === 'role' ? createRole(doc, user, name, typeOf(i.type) ?? '')
        : i.list === 'label' ? createOrgCategory(doc, user, name, '', i.usedFor)
        : i.list === 'address-label' ? createAddressLabel(doc, user, name)
        : i.list === 'generation' ? createGeneration(doc, user)
        : createSocialService(doc, user, name, i.url ?? '')
      if (i.list === 'generation') setVal(doc, user, getThing(doc, x)!, 'label', name)
      if (i.list === 'label') set(c, x, i.list, { front: i.front, type: i.type, emoji: i.emoji, icon: i.icon, color: i.color })
      if (['generation', 'address-label'].includes(i.list) || (i.list === 'connection-category' && i.type)) set(c, x, i.list, i.list === 'connection-category' ? { type: i.type } : i)
      return shown(c, x, i.list)
    },
  }),
  action({
    name: 'change_list_entry',
    title: 'api.change-list-entry',
    about: 'Changes an entry of a list, everywhere it is used: its name, type, symbol, colour and so on (ids from get_options).',
    effect: 'change',
    needs: ['lists.write', 'lists.read'],
    input: object({ id: id('Id of the entry.'), name: maybe(text('New name.', { minLength: 1, maxLength: 200 })), ...settings }),
    run: (c, i) => {
      const t = thing(c, i.id, 'write', Object.values(LISTS)), of = (Object.keys(LISTS) as List[]).find((k) => LISTS[k] === kindOf(t))!
      fits(of, i)
      set(c, i.id, of, i)
      if (i.name) {
        const name = i.name.trim(), role = of === 'role' && orgRoles(c.doc).find((r) => r.id === i.id), label = of === 'address-label' && personLabels(c.doc).find((l) => l.id === i.id)
        if (namesIn(c, of).some(([n, x]) => x !== i.id && n.trim().toLowerCase() === name.toLowerCase())) throw bad(`There is another entry called "${name}"`)
        if (role) renameRole(c.doc, c.user, role, name)
        else if (label) renamePersonLabel(c.doc, c.user, label, name)
        else if (of === 'label') renameOrgCategory(c.doc, c.user, i.id, name)
        else setVal(c.doc, c.user, t, 'label', name)
      }
      return shown(c, i.id, of)
    },
  }),
  action({
    name: 'translate_name',
    title: 'api.translate-name',
    about: 'Says how a name that somebody gave in the address book (a category, role, label, generation) is called in other languages. It is shown like that to those who use the app in that language.',
    effect: 'change',
    needs: ['lists.write', 'lists.read'],
    input: object({ name: text('The name as it is.', { minLength: 1, maxLength: 200 }), texts: { ...list(object({ language: text('Language code such as "en-GB" or "de-DE".', { pattern: String.raw`^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$` }), text: text('The name in it.', { minLength: 1, maxLength: 200 }) }), 'The translations.', 20), minItems: 1 } }),
    run: (c, i) => {
      const now = textsOf(c.doc, i.name), main = Object.keys(now)[0]
      // the name itself stays: everything that has it goes by it
      const texts = { ...now, ...Object.fromEntries(i.texts.filter((x) => x.language !== main).map((x) => [x.language, x.text.trim()])) }
      setTexts(c.doc, texts, main)
      return { name: i.name, texts: textsOf(c.doc, i.name) }
    },
  }),
  action({
    name: 'rename_label',
    title: 'api.rename-label',
    about: 'Renames a label somebody typed, everywhere it is used: of phone numbers, emails, dates, nicknames ("Büro 2").',
    effect: 'change',
    needs: ['lists.write', 'fields.write', 'lists.read'],
    input: object({ label: text('The label as it is.', { minLength: 1 }), to: text('The new one.', { minLength: 1, maxLength: 200 }) }),
    run: (c, i) => {
      const l = ownLabels(c.doc).find((x) => x.name.toLowerCase() === i.label.trim().toLowerCase())
      if (!l) throw new ApiError('missing', `Nobody uses the label "${i.label}", or it comes with the app`)
      renameOwnLabel(c.doc, c.user, l, i.to.trim())
      return { renamed: l.name, to: i.to.trim(), uses: l.uses.length }
    },
  }),
]
