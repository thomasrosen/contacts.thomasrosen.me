import { answer } from '../../model/inbox'
import { changeKind, whyNoChange } from '../../model/changeKind'
import { keepApart } from '../../model/duplicates'
import { deleteEvent, restoreEvent } from '../../model/events'
import { addLink, addProp, categoryFits, categoryOf, checked, createThing, currentPhoto, defaultDir, deletedPropsOf, detailOf, displayName, endKindOf, getThing, historyOf, kindOf, LINK_DETAIL_KEYS, linksBetween, linkOf, linksOf, liveCategories, liveThings, mergeThings, propsOf, propValue, removeProp, resolveWho, selectPhoto, setCore, setDetail, setLinkCategory, setLinkDir, setProp, softDeleteThing, type LinkDetailKey } from '../../model/ops'
import { deletePersonLabel, personLabels } from '../../model/places'
import { deleteRole, orgRoles } from '../../model/roles'
import { KIND, TYPES, type YProp, type YThing } from '../../model/schema'
import { copySources, editSource, removeSource, sourcesOf, tidySource, type NewSource } from '../../model/sources'
import { allSubTasks, deleteTask, restoreTask } from '../../model/tasks'
import { thingRank } from '../../model/fuzzy'
import { extraOf } from '../../model/address'
import { everything, field, link, nameOf, ref, sentence } from '../describe'
import { addField, addSources, checkAddressLabels, checkedSource, checkedValue, checkSaysWhere, extras, fieldChange, keptLabel, newField, setGeo, SINGLE, source, sources } from '../given'
import { areaOfKind, type Permission } from '../permissions'
import { action, ApiError, areaOf, bad, media, mediaName, need, thing, type Context } from '../run'
import { approx, date, id, list, maybe, object, oneOf, text, yes } from '../schema'

/* People, organisations, their fields and connections; deleting and bringing back of anything. */

const PEOPLE = [KIND.person, KIND.org] as const
const entry = (t: YThing, x: string): YProp => {
  const p = propsOf(t).find(([y]) => y === x)?.[1]
  if (!p) throw new ApiError('missing', `No field with id "${x}" there. "get" gives the ids of all fields.`)
  return p
}
/** Fields of people and organisations have a permission of their own; those of an event belong to the event. */
const fieldArea = (t: YThing) => (PEOPLE.includes(kindOf(t) as 'person') ? 'fields' : areaOf(t))

/** Somebody of that name is there already: said along, so that nobody is entered twice. */
const alike = (c: Context, name: string, kind: string, not: string) =>
  liveThings(c.doc, kind).filter(([x, t]) => x !== not && (thingRank(t, name) ?? 9) <= 1).slice(0, 5).map(([x]) => ref(c, x))

const newOne = (kind: 'person' | 'org') =>
  action({
    name: kind === KIND.person ? 'create_person' : 'create_organisation',
    title: kind === KIND.person ? 'api.create-person' : 'api.create-org',
    about: kind === KIND.person ? 'Adds a person. Search first whether they are there already. Put every part of what is known into its own field; connections to others are made with connect afterwards.' : 'Adds an organisation (company, club, school, group, department). Search first whether it is there already.',
    effect: 'add',
    needs: kind === KIND.person ? ['people.write', 'people.read', 'fields.write'] : ['orgs.write', 'orgs.read', 'fields.write'],
    input: object({ fields: { ...list(newField, 'What is known. People need givenName, familyName or nickname, organisations name.', 60), minItems: 1 } }),
    run: async (c, i) => {
      const names = i.fields.filter((f) => ['givenName', 'familyName', 'nickname', 'name'].includes(f.key) && f.value?.trim())
      if (!names.length) throw bad('A name is missing')
      checkAddressLabels(c, kind, i.fields)
      const x = createThing(c.doc, c.user, kind), t = getThing(c.doc, x)!
      for (const f of i.fields) await addField(c, t, f)
      const same = alike(c, displayName(t), kind, x)
      return { created: await everything(c, x, t), ...(same.length ? { similarAlreadyThere: same, hint: 'If one of them is the same, ask the person whether to merge them.' } : {}) }
    },
  })

const what = async (c: Context, x: string) => {
  const t = getThing(c.doc, x)
  if (t) return { t, name: nameOf(c, thing(c, x, 'delete') && x) || x }
  const m = await media(c, x, 'delete')
  return { m, name: mediaName(m) }
}
const NO_CHANGE = { kind: 'This has no type that can be changed', part: 'A street, town or country is there because addresses lie in it, and stays a place', account: 'Whoever has an account stays a person' }
const DELETABLE: string[] = Object.values(KIND).filter((k) => k !== KIND.holiday)

/** The entry behind "role", "start" … of a connection, or an id. */
const fieldOf = (t: YThing, x: string): [string, YProp] => {
  if (kindOf(t) === KIND.link) {
    const d = (LINK_DETAIL_KEYS as readonly string[]).includes(x) ? detailOf(t, x as LinkDetailKey) : undefined
    if (d) return d
    if (!['role', 'date', 'note'].includes(String(entry(t, x).get('key')))) throw bad('That belongs to the connection itself. Use change_connection or delete.')
  }
  const p = entry(t, x), key = String(p.get('key'))
  if (kindOf(t) === KIND.event && ['title', 'eventType', 'rrule'].includes(key)) throw bad('Use change_event for that.')
  if (kindOf(t) === KIND.task && ['title', 'done', 'partOf', 'date'].includes(key)) throw bad('Use change_task for that.')
  if (!PEOPLE.includes(kindOf(t) as 'person') && ![KIND.link, KIND.event, KIND.task, KIND.place].includes(kindOf(t) as 'link')) throw bad('Fields can be removed from people, organisations, connections, events, tasks and places.')
  return [x, p]
}

const direction = maybe(oneOf(['forward', 'backward', 'both'], 'Which way a directed category reads: forward "a … b", backward "b … a". Left out: what fits.'))
const DIRS = { forward: 'ab', backward: 'ba', both: 'both' } as const
const details = {
  role: maybe(text('Role or job title ("Frontend Developer"), or what they are to each other ("beste Freundin").', { minLength: 1 })),
  start: maybe(date('Since when.')),
  startApprox: maybe(approx('For the start.')),
  end: maybe(date('Until when. Only if it is over.')),
  endApprox: maybe(approx('For the end.')),
  note: maybe(text('A note about the connection.', { minLength: 1, maxLength: 50_000 })),
}
function setDetails(c: Context, t: YThing, i: { role?: string; start?: string; startApprox?: string; end?: string; endApprox?: string; note?: string }) {
  for (const k of LINK_DETAIL_KEYS) if (i[k] !== undefined) setDetail(c.doc, c.user, t, k, i[k]!)
  for (const k of ['start', 'end'] as const) {
    const a = i[`${k}Approx`], p = detailOf(t, k)
    if (a !== undefined && p) setProp(c.doc, c.user, t, p[0], 'approx', a)
  }
}
function category(c: Context, x: string, a: YThing, b: YThing) {
  if (!liveCategories(c.doc).some((k) => k.id === x)) throw new ApiError('missing', `No connection category "${x}". get_options lists them.`)
  const cat = categoryOf(c.doc, x), fit = categoryFits(cat, endKindOf(a), endKindOf(b))
  if (!fit.ab && !fit.ba) throw bad(`"${cat.label}" does not fit between ${kindOf(a)} and ${kindOf(b)}`)
  return { cat, fit }
}
function wanted(fit: { ab: boolean; ba: boolean }, directed: boolean, d: 'forward' | 'backward' | 'both') {
  if (directed ? (d !== 'backward' && !fit.ab) || (d !== 'forward' && !fit.ba) : d !== 'both') throw bad(directed ? `This category does not work ${d} between these two` : 'This category has no direction')
  return DIRS[d]
}

export const people = [
  newOne(KIND.person),
  newOne(KIND.org),
  action({
    name: 'add_fields',
    title: 'api.add-fields',
    about: 'Adds fields to a person or an organisation: phone, email, address, birthday, online profile, language, nickname, note and so on. Look with get first whether it is there already. Never overwrites anything.',
    effect: 'add',
    needs: ['fields.write', 'fields.read'],
    input: object({ id: id('Id of the person or organisation.'), fields: { ...list(newField, 'The new fields.', 60), minItems: 1 } }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'read', PEOPLE), out: unknown[] = []
      checkAddressLabels(c, kindOf(t), i.fields)
      for (const f of i.fields) {
        const x = await addField(c, t, f)
        out.push(field(c, x, entry(t, x)))
      }
      return { to: ref(c, i.id), added: out }
    },
  }),
  action({
    name: 'change_field',
    title: 'api.change-field',
    about: 'Changes one field of a person or an organisation. The old value stays in its history. When somebody moved, changed jobs or has a new phone number or email, do not overwrite: give the old one an end ("to") and add a new one.',
    effect: 'change',
    needs: ['fields.write', 'fields.read'],
    input: object({ id: id('Id of the person or organisation.'), field: id('Id of the field, from get.'), change: fieldChange, checked: maybe(yes('The person says that what the app entered by itself ("auto") is right. Any change says that too.')), sources }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'read', PEOPLE), p = entry(t, i.field), stored = String(p.get('key')), key = stored === 'orgCategory' ? 'category' : stored
      checkAddressLabels(c, kindOf(t), [{ key, label: i.change.label }])
      const { value, label, comment } = i.change, extra = extras(c, key, i.change)
      if (value !== undefined) setProp(c.doc, c.user, t, i.field, 'value', checkedValue(c, kindOf(t), key, value))
      if (label !== undefined) setProp(c.doc, c.user, t, i.field, 'label', keptLabel(c, kindOf(t), stored, label))
      if (comment !== undefined) setProp(c.doc, c.user, t, i.field, 'comment', comment)
      for (const [k, v] of Object.entries(extra)) setProp(c.doc, c.user, t, i.field, k, v)
      setGeo(c, t, i.field, i.change.geo)
      if (i.checked) checked(c.doc, c.user, [p])
      await addSources(c, p, i.sources)
      return field(c, i.field, p, true)
    },
  }),
  action({
    name: 'remove_field',
    title: 'api.remove-field',
    about: 'Takes one field away from a person, organisation, connection, event or place: a phone number, an address, a guest of an event, "role", "start", "end" or "note" of a connection, or "portrait" for the profile picture. It can be restored.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the entry.'), field: id('Id of the field, from get; or role, start, end, note, portrait.') }),
    preview: (c, i) => {
      const t = removable(c, i.id, i.field)
      if (i.field === 'portrait') return `Removes the profile picture of ${nameOf(c, i.id)}`
      const [x, p] = fieldOf(t, i.field), f = field(c, x, p)
      const v = ['host', 'guest', 'assignee'].includes(String(f.key)) ? nameOf(c, String(f.value)) : (f.address?.text ?? f.value)
      return `Removes ${[f.key, f.label].filter(Boolean).join(' ')}${v ? ` "${String(v).slice(0, 200)}"` : ''} from ${nameOf(c, i.id)}`
    },
    run: (c, i) => {
      const t = removable(c, i.id, i.field)
      if (i.field === 'portrait') selectPhoto(c.doc, c.user, t, null)
      else removeProp(c.doc, c.user, t, fieldOf(t, i.field)[0])
      return { removed: i.field, from: ref(c, i.id) }
    },
  }),
  action({
    name: 'set_core_member',
    title: 'api.set-core',
    about: 'Marks a person or organisation as a core member of the address book, or takes that back.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the person or organisation.'), core: yes('Whether it is one.') }),
    run: (c, i) => {
      thing(c, i.id, 'write', PEOPLE)
      setCore(c.doc, i.id, i.core)
      return { ...ref(c, i.id), core: i.core }
    },
  }),
  action({
    name: 'connect',
    title: 'api.connect',
    about: 'Connects two people or organisations: family, friendship, work, membership … The category comes from get_options (use "between"). Family: prefer parent, child, sibling and couple over vague ones. The same two can have several connections, for example two jobs one after the other.',
    effect: 'add',
    needs: ['links.write', 'links.read'],
    input: object({ a: id('The first person or organisation.'), b: id('The second.'), category: id('Id of the connection category. It reads "a <category> b".'), direction, ...details, sources }),
    run: async (c, i) => {
      if (i.a === i.b) throw bad('Nobody can be connected with themselves')
      const a = thing(c, i.a, 'read', PEOPLE), b = thing(c, i.b, 'read', PEOPLE), { cat, fit } = category(c, i.category, a, b)
      const dir = i.direction ? wanted(fit, cat.directed, i.direction) : defaultDir(cat, endKindOf(a), endKindOf(b))
      const same = linksBetween(c.doc, i.a, i.b).filter((l) => l.category === i.category)
      if (same.length && !i.role && !i.start && !i.end) throw bad(`They are connected like that already: ${same.map((l) => `"${sentence(c, l)}" (${l.id})`).join(', ')}. Use change_connection.`)
      const x = addLink(c.doc, c.user, i.a, i.b, i.category, dir), t = getThing(c.doc, x)!
      setDetails(c, t, i)
      await addSources(c, t, i.sources)
      return link(c, linkOf(x, t))
    },
  }),
  action({
    name: 'change_connection',
    title: 'api.change-connection',
    about: 'Changes a connection: category, direction, role, start, end or note. When a job or relationship is over, set the end and keep it.',
    effect: 'change',
    needs: ['links.write', 'links.read'],
    input: object({ id: id('Id of the connection.'), category: maybe(id('New category.')), direction, ...details, sources }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'write', [KIND.link]), l = linkOf(i.id, t), a = thing(c, l.from, 'read', PEOPLE), b = thing(c, l.to, 'read', PEOPLE)
      const { cat, fit } = i.category || i.direction ? category(c, i.category ?? l.category, a, b) : { cat: undefined, fit: undefined }
      if (i.category) setLinkCategory(c.doc, c.user, l, i.category)
      if (i.direction) setLinkDir(c.doc, c.user, linkOf(i.id, t), l.from, wanted(fit!, cat!.directed, i.direction))
      setDetails(c, t, i)
      await addSources(c, t, i.sources)
      return link(c, linkOf(i.id, t))
    },
  }),
  action({
    name: 'add_sources',
    title: 'api.add-sources',
    about: 'Says where something is from: for a field of a person or organisation (always with "field", for each field it says; a birth certificate for the names, the birthday, and the connections to the parents), or for a whole connection, event, place or fact.',
    effect: 'add',
    needs: [],
    input: object({ id: id('Id of the entry.'), field: maybe(id('Id of the field, from get. People and organisations need one.')), sources: { ...list(source, 'The sources.', 20), minItems: 1 } }),
    run: async (c, i) => {
      const { t, y } = place(c, i.id, i.field, 'write')
      if (!i.field && PEOPLE.includes(kindOf(t) as 'person')) throw bad('People and organisations have no sources as a whole. Give the "field" it says (see get), once for each, or name the connection')
      return { added: await addSources(c, y, i.sources) }
    },
  }),
  action({
    name: 'change_source',
    title: 'api.change-source',
    about: 'Corrects a source: another document, fact, person or web page, other words, page, second or text. What is left out stays. With another document, fact or person, the old words and the spot go unless you give new ones.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the entry.'), field: maybe(id('Id of the field, if it is there.')), source: id('Id of the source, from get.'), change: source, clear: maybe(list(oneOf(['media', 'fact', 'person', 'url', 'words', 'page', 'second', 'text'], 'What to empty.'), 'What the source should not have any more.', 8)) }),
    run: async (c, i) => {
      const { y } = place(c, i.id, i.field, 'write'), was = sourcesOf(y).find((s) => s.id === i.source)
      if (!was) throw new ApiError('missing', 'No such source there')
      const { at, ...change } = await checkedSource(c, i.change), gone = (k: NonNullable<typeof i.clear>[number]) => !!i.clear?.includes(k)
      const other = (!!change.media && change.media !== was.media) || (!!change.fact && change.fact !== was.fact) || (!!change.person && change.person !== was.person)
      const old: NewSource = other ? {} : Object.fromEntries(Object.entries(was).filter(([k]) => !gone(k as 'media')))
      const next = tidySource({ ...old, ...change, at: { ...(gone('page') ? {} : { page: old.at?.page }), ...(gone('second') ? {} : { start: old.at?.start }), rects: old.at?.rects, ...at } }, other ? undefined : was)
      checkSaysWhere(next)
      editSource(c.doc, [{ y, id: was.id }], was, next)
      return { changed: was.id, source: next }
    },
  }),
  action({
    name: 'remove_source',
    title: 'api.remove-source',
    about: 'Takes a source away from a field or an entry. This cannot be undone.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of the entry.'), field: maybe(id('Id of the field, if it is there.')), source: id('Id of the source.') }),
    preview: (c, i) => {
      const s = sourcesOf(place(c, i.id, i.field, 'delete').y).find((x) => x.id === i.source)
      if (!s) throw new ApiError('missing', 'No such source there')
      return `Removes the source "${s.words ?? s.text ?? (s.person && nameOf(c, resolveWho(c.doc, s.person))) ?? s.url ?? s.media ?? s.fact}" from ${nameOf(c, i.id)}`
    },
    run: (c, i) => {
      removeSource(c.doc, place(c, i.id, i.field, 'delete').y, i.source)
      return { removed: i.source }
    },
  }),
  action({
    name: 'delete',
    title: 'api.delete',
    about: 'Deletes a person, organisation, connection, event, place, fact, thing, an entry of a list (category, role, generation …), or a photo or file. It goes to the trash and can be restored; photos and files are gone for good after 30 days. Often it is better to change something or set an end.',
    effect: 'danger',
    needs: [],
    input: object({ id: id('Id of what to delete.'), withParts: maybe(yes('Event: also delete the events that are part of it.')) }),
    preview: async (c, i) => {
      const { t, m, name } = await what(c, i.id)
      if (m) return `Deletes the file "${name}"`
      mayDelete(c, i.id, t!)
      const links = PEOPLE.includes(kindOf(t) as 'person') ? linksOf(c.doc, i.id).length : 0
      const steps = kindOf(t) === KIND.task ? allSubTasks(c.doc, i.id).length : 0
      return `Deletes the ${KIND_WORDS[kindOf(t)] ?? kindOf(t)} "${name.slice(0, 200)}"${links ? `, with ${links} connections` : ''}${steps ? `, with ${steps} subtasks` : ''}`
    },
    run: async (c, i) => {
      const { t, m, name } = await what(c, i.id)
      if (m) await c.library.change(m.id, { by: c.user, deleted: true })
      else {
        mayDelete(c, i.id, t!)
        const kind = kindOf(t), role = kind === KIND.role && orgRoles(c.doc).find((r) => r.id === i.id), label = kind === KIND.addressLabel && personLabels(c.doc).find((l) => l.id === i.id)
        if (label && label.type === 'live') throw bad('The label of live locations can not be deleted')
        if (kind === KIND.event) deleteEvent(c.doc, c.user, i.id, !!i.withParts)
        else if (kind === KIND.task) deleteTask(c.doc, c.user, i.id)
        else if (role) deleteRole(c.doc, c.user, role)
        else if (label) deletePersonLabel(c.doc, c.user, label)
        else softDeleteThing(c.doc, c.user, i.id)
      }
      return { deleted: i.id, name, restorable: true }
    },
  }),
  action({
    name: 'restore',
    title: 'api.restore',
    about: 'Brings something back from the trash, or a removed field of an entry (get with history lists them).',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the entry or file.'), field: maybe(id('Id of the removed field.')) }),
    run: async (c, i) => {
      const t = getThing(c.doc, i.id)
      if (!t) {
        const m = await media(c, i.id, 'write')
        await c.library.change(m.id, { by: c.user, deleted: false })
        return { restored: m.id, name: mediaName(m) }
      }
      if (i.field) {
        thing(c, i.id, 'read')
        need(c, `${fieldArea(t)}.write`)
        const all = getThing(c.doc, i.id)!.get('props') as Map<string, YProp> | undefined, p = all?.get(i.field), key = String(p?.get('key') ?? '')
        const gone = p && deletedPropsOf(t, key).find(([x]) => x === i.field)
        if (!gone) throw new ApiError('missing', 'No removed field with that id')
        if (SINGLE.includes(key) && propsOf(t, key).some(([, x]) => propValue(x).trim())) throw bad(`There is another ${key} now. Use change_field.`)
        const value = propValue(p) || historyOf(p)[0]?.value || ''
        const x = addProp(c.doc, c.user, t, key, { value, label: String(p.get('label') ?? ''), comment: String(p.get('comment') ?? ''), text: typeof p.get('value') !== 'string', extra: extraOf(p) })
        c.doc.transact(() => copySources(p, entry(t, x)))
        return field(c, x, entry(t, x))
      }
      thing(c, i.id, 'write', undefined, true)
      if (!t.get('deletedAt')) throw bad('It is not deleted')
      if (t.get('mergedInto')) throw bad('It was merged into another entry')
      if (kindOf(t) === KIND.event) restoreEvent(c.doc, c.user, i.id)
      else if (kindOf(t) === KIND.task) restoreTask(c.doc, c.user, i.id)
      else softDeleteThing(c.doc, c.user, i.id, false)
      return { restored: ref(c, i.id) }
    },
  }),
  action({
    name: 'not_duplicates',
    title: 'api.not-duplicates',
    about: 'Says that these entries are not the same, so that get_duplicates does not name them together any more.',
    effect: 'change',
    needs: [],
    input: object({ ids: { ...list(id('Id.'), 'Which are different from each other.', 20), minItems: 2 }, undo: maybe(yes('Takes that back.')) }),
    run: (c, i) => {
      const ids = [...new Set(i.ids)]
      for (const x of ids) thing(c, x, 'write', [...PEOPLE, KIND.topic])
      if (ids.length < 2) throw bad('At least two are needed')
      keepApart(c.doc, ids, !i.undo)
      return { different: !i.undo, entries: ids.map((x) => ref(c, x)) }
    },
  }),
  action({
    name: 'answer_notification',
    title: 'api.answer-notification',
    about: 'Skips a notification of get_notifications for everybody because nobody is interested in it, or says that it was done. Nothing else changes, and it can be brought back.',
    effect: 'change',
    needs: ['lists.write'],
    input: object({ notification: text('"notification" from get_notifications.', { pattern: '^(double|kin|org|place|copies|date):.+$' }), answer: oneOf(['skipped', 'done', 'open'] as const, 'open: brings it back.') }),
    run: (c, i) => {
      answer(c.doc, c.user, i.notification, i.answer === 'open' ? undefined : i.answer)
      return { notification: i.notification, answer: i.answer }
    },
  }),
  action({
    name: 'change_type',
    title: 'api.change-type',
    about: 'Makes a person, organisation, place, event or thing one of the others, such as an organisation a place. It stays the same object with the same id, and its name goes along. Nothing is lost: fields and connections the new type does not use are not shown, and there again once it is changed back. Everybody who sees anything of it sees its type. Read get_help "types" first.',
    effect: 'change',
    needs: [],
    input: object({ id: id('Id of the object.'), type: oneOf(TYPES, 'What it is to be. topic: a thing or subject.') }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'write', TYPES), why = whyNoChange(t, c.user)
      need(c, `${areaOfKind(i.type)}.write` as Permission, `${areaOfKind(i.type)}.read` as Permission)
      if (why && why !== 'right') throw bad(NO_CHANGE[why])
      changeKind(c.doc, c.user, i.id, i.type)
      return everything(c, i.id, t)
    },
  }),
  action({
    name: 'merge',
    title: 'api.merge',
    about: 'Merges people, organisations or things that are the same into one, with everything that belongs to them. This cannot be undone in one step.',
    effect: 'danger',
    needs: [],
    input: object({ ids: { ...list(id('Id.'), 'What is the same. The oldest entry stays.', 20), minItems: 2 } }),
    preview: (c, i) => `Merges ${mergeable(c, i.ids).map((x) => `"${nameOf(c, x)}"`).join(', ')} into one`,
    run: async (c, i) => {
      const x = mergeThings(c.doc, c.user, mergeable(c, i.ids))
      return { merged: await everything(c, x, getThing(c.doc, x)!) }
    },
  }),
]

const KIND_WORDS: Record<string, string> = { person: 'person', org: 'organisation', link: 'connection', event: 'event', task: 'task', place: 'place', fact: 'fact', topic: 'thing', category: 'connection category', role: 'role', generation: 'generation', orgCategory: 'label', addressLabel: 'address label', socialService: 'online service' }

function mayDelete(c: Context, x: string, t: YThing) {
  if (!DELETABLE.includes(kindOf(t))) throw bad('That cannot be deleted')
  if (x === c.user) throw bad('That is the person this API key acts as')
}
function mergeable(c: Context, ids: string[]) {
  const all = [...new Set(ids)], kinds = new Set(all.map((x) => kindOf(thing(c, x, 'delete', [...PEOPLE, KIND.topic]))))
  if (all.length < 2 || kinds.size > 1) throw bad('Merging needs at least two of the same kind')
  need(c, `${areaOfKind([...kinds][0])}.write` as Permission)
  if (!kinds.has(KIND.topic)) need(c, 'fields.write', 'fields.read', 'links.write', 'links.read')
  if (all.includes(c.user) && mergeKeeps(c, all) !== c.user) throw bad('One of them is the person this API key acts as')
  return all
}
const mergeKeeps = (c: Context, ids: string[]) => [...ids].sort((a, b) => Number(getThing(c.doc, a)?.get('createdAt') ?? 0) - Number(getThing(c.doc, b)?.get('createdAt') ?? 0))[0]

function removable(c: Context, x: string, f: string) {
  const t = thing(c, x, 'read')
  if (f === 'portrait') {
    need(c, 'portraits.delete')
    if (!currentPhoto(t)) throw bad('There is no profile picture')
  } else need(c, `${fieldArea(t)}.delete`)
  return t
}
function place(c: Context, x: string, f: string | undefined, verb: 'write' | 'delete') {
  const t = thing(c, x, 'read')
  need(c, `${f ? fieldArea(t) : areaOf(t)}.${verb}`)
  return { t, y: f ? entry(t, f) : t }
}
