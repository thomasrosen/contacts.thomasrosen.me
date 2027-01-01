import { computeDashboard } from '../../model/dashboard'
import { firstAndLastDay, liveEvents, splitWhen, startsAt, type EventInfo } from '../../model/events'
import { askFacts, liveFacts } from '../../model/facts'
import { fieldsFor } from '../../model/fields'
import { thingRank } from '../../model/fuzzy'
import { namedGenerations } from '../../model/generations'
import { birthYear, familyMembers, kinName, parentsByChild, relationOf, stepText } from '../../model/kinship'
import { LEVELS } from '../../model/languages'
import { lifeOf, lifeText, type LifeEntry } from '../../model/life'
import { guessMakersOf, type MakerGuess } from '../../model/makers'
import { hasPicture, isCode, isNote, sortTime, type Media } from '../../model/media'
import { CATEGORY_TYPES, categoryOf, collator, dateWithLabel, deletedPropsOf, displayName, endKindOf, fittingCategories, getThing, isDeleted, kindOf, linksBetween, linksOf, liveCategories, liveLinks, liveSocialServices, liveThings, mergedIds, personSubInfo, propsOf, propValue, storedLabels, whoName, type CategoryInfo } from '../../model/ops'
import { orgsAbove, orgsBelow, orgStructure } from '../../model/orgTree'
import { EVENT_TYPES, holidaysIn, isYearly } from '../../model/ownHolidays'
import { pilesAsk } from '../../model/eventTime'
import { pileNames, type Knows } from '../../model/pileNames'
import { findPile, flat, pileKind, pileOf, PILES_BY, scopeOf, type Pile, type Scope } from '../../model/piles'
import { labelIds, labelsOn } from '../../model/mediaLabels'
import { likeOf, similarAmong } from '../../model/photoAlike'
import { byRank, dateHint, infoOf, stackAround } from '../../model/stacks'
import { hasColor, parseColor } from '../../model/photoColors'
import { categoriesOf, frontLabels, orgCategories, personLabels } from '../../model/places'
import { orgRoles, ROLE_TYPE_GROUPS } from '../../model/roles'
import { getRoots, KIND } from '../../model/schema'
import { dayText, specialDaysOf } from '../../model/specialDays'
import { adjacency, computeStats, shortestPath } from '../../model/stats'
import { findAll } from '../../model/search'
import { duplicates } from '../../model/duplicates'
import { spare } from '../../model/copies'
import { partTitle } from '../../model/placeLevels'
import { keptPlace, type KnownPart } from '../../model/placeParts'
import { endsOf, openItems, pastItems, SORTS, tidyBook, tidyFiles } from '../../model/inbox'
import { byDue, liveTasks, tasksOfEvent, tasksOfPerson } from '../../model/tasks'
import { fold } from '../../model/text'
import { matters } from '../../model/matters'
import { relevantPeople, togetherText } from '../../model/together'
import { exportVCards } from '../../model/vcard'
import { decode } from '../../model/writtenText'
import { everything, event, fact, field, filled, iso, KINDS, link, looks, medium, nameOf, ref, refs, task } from '../describe'
import { AREAS, areaOfKind, areaOfMedia, type Permission } from '../permissions'
import { action, areaOf, bad, media, mediaName, need, sees, thing, WithPicture, type Context } from '../run'
import { id, list, maybe, object, oneOf, text, whole, yes } from '../schema'

/** So many letters of a text are given in one answer. */
const AT_ONCE = 500_000

/* Everything that only looks. */

const PEOPLE = [KIND.person, KIND.org] as const
/** What the search looks through. */
const SEARCHED = ['people', 'orgs', 'fields', 'links', 'facts', 'events', 'places', 'lists'] as const
const paging = { limit: maybe(whole('How many at most. Default 50.', 1, 500)), offset: maybe(whole('Skip this many, for the next page.', 0, 1_000_000)) }
const page = <T>(all: T[], { limit = 50, offset = 0 }: { limit?: number; offset?: number }) => ({ total: all.length, items: all.slice(offset, offset + limit), ...(offset + limit < all.length ? { nextOffset: offset + limit } : {}) })

const short = (c: Context, x: string) => {
  const t = getThing(c.doc, x)
  const people = kindOf(t) === KIND.person && c.may('fields.read') && c.may('links.read') && c.may('orgs.read')
  return filled({ ...ref(c, x), about: people ? personSubInfo(c.doc, x, t, 'short') : undefined })
}
const category = (c: Context, x: CategoryInfo) =>
  filled({ id: x.id, name: x.label, nameWhenEnded: x.labelPast, directed: x.directed, reverse: x.reverse?.id, reverseName: x.reverse?.label, type: x.type, icon: x.icon, color: x.color, from: x.fromKinds, to: x.toKinds, used: liveLinks(c.doc).filter((l) => l.category === x.id).length })

export const reading = [
  action({
    name: 'overview',
    title: 'api.overview',
    about: 'What is in the address book, how much of it, who you act as and what this API key may do. A good first call.',
    effect: 'read',
    needs: [],
    input: object({}),
    run: async (c) => {
      const files = (await c.library.all()).filter((m) => !m.deletedAt && !m.purged && sees(c, m))
      return {
        today: new Date().toISOString().slice(0, 10),
        actingAs: { id: c.user, name: displayName(getThing(c.doc, c.user)) },
        counts: { ...Object.fromEntries(KINDS.flatMap((k) => (c.may(`${areaOfKind(k)}.read`) ? [[k, k === 'link' ? liveLinks(c.doc).length : liveThings(c.doc, k).length]] : []))), media: files.length },
        permissions: Object.fromEntries(AREAS.map((a) => [a, (['read', 'write', 'delete'] as const).filter((v) => c.may(`${a}.${v}` as Permission))])),
      }
    },
  }),
  action({
    name: 'search',
    title: 'api.search',
    about: 'Finds people, organisations, events, tasks, places, facts and things by name, phone number, email, address, note or any other text, also through what they are connected with; tolerates typing mistakes. Best matches first ("match", 0 to 1). Also understands sentences like "people in Berlin", "events with Anna in summer 2024", "people who have their birthday in May" in German and English, and conditions like kind:person in:"Berlin"|"Hamburg" date:2020..2023 -label:"Friends". Always search before creating somebody, so that nobody ends up in the address book twice. Photos and files: list_media.',
    effect: 'read',
    needs: [],
    input: object({ query: text('What to look for.', { minLength: 1, maxLength: 200 }), kinds: maybe(list(oneOf(KINDS.filter((k) => k !== 'link'), 'kind'), 'Only these kinds.')), ...paging }),
    run: (c, i) => {
      const kinds: string[] = i.kinds?.length ? i.kinds : KINDS.filter((k) => k !== 'link')
      // it finds one thing through others, so only for whoever may read all of them
      const hits = SEARCHED.every((a) => c.may(`${a}.read`)) ? findAll(c.doc, i.query, { files: { list: [], stamp: 'api' } }) : null
      const items = (hits?.hits ?? []).flatMap(({ i: at, s }) => {
        const { id, t } = hits!.ix.nodes[at]
        return t && kinds.includes(kindOf(t)) ? [{ id, match: Math.round(s * 100) / 100 }] : []
      })
      if (items.length) {
        const out = page(items, i)
        return { ...out, items: out.items.map((f) => filled({ ...short(c, f.id), match: f.match })) }
      }
      const words = fold(i.query).split(/\s+/).filter(Boolean), found: { id: string; rank: number; where?: string }[] = []
      for (const kind of kinds) {
        if (!c.may(`${areaOfKind(kind)}.read`)) continue
        for (const [x, t] of liveThings(c.doc, kind)) {
          const rank = kind === KIND.person || kind === KIND.org ? thingRank(t, i.query) : words.every((w) => fold(nameOf(c, x)).includes(w)) ? 1 : null
          if (rank !== null) found.push({ id: x, rank })
          else if (c.may('fields.read') || (kind !== KIND.person && kind !== KIND.org)) {
            const hit = propsOf(t).find(([, p]) => {
              const s = fold([propValue(p), p.get('label'), p.get('comment'), p.get('street'), p.get('houseNumber'), p.get('postalCode'), p.get('locality')].filter(Boolean).join(' '))
              return words.every((w) => s.includes(w)) || (/^[+\d][\d ()/-]{4,}$/.test(i.query) && s.replace(/\D/g, '').includes(i.query.replace(/\D/g, '').replace(/^0+/, '')))
            })
            if (hit) found.push({ id: x, rank: 1000, where: String(hit[1].get('key')) })
          }
        }
      }
      const out = page(found.sort((a, b) => a.rank - b.rank), i)
      return { ...out, items: out.items.map((f) => filled({ ...short(c, f.id), foundIn: f.where })) }
    },
  }),
  action({
    name: 'get',
    title: 'api.get',
    about: 'Everything about one entry by its id: a person, organisation, event, task, place, fact, thing or connection, with all fields, connections, events, facts, photos and sources. The "field" ids in it are what change_field and remove_field take. With history: also what fields said before.',
    effect: 'read',
    needs: [],
    input: object({ id: id('Id of the entry.'), history: maybe(yes('Also earlier values of the fields and removed fields.')) }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'read')
      const all = await everything(c, i.id, t)
      if (!i.history || (PEOPLE.includes(kindOf(t) as 'person') && !c.may('fields.read'))) return all
      const removed = Object.keys(fieldsFor(kindOf(t))).flatMap((k) => deletedPropsOf(t, k))
      return { ...all, history: propsOf(t).map(([x, p]) => field(c, x, p, true)).filter((f) => f.history), removedFields: removed.map(([x, p]) => ({ ...field(c, x, p, true), removed: iso(p.get('deletedAt')), removedBy: whoName(c.doc, p.get('deletedBy')) })) }
    },
  }),
  action({
    name: 'list',
    title: 'api.list',
    about: 'Lists all entries of one kind, sorted by name (events and facts: newest first; tasks: what is due first, then without a date, those done last).',
    effect: 'read',
    needs: [],
    input: object({ kind: oneOf(KINDS, 'What to list.'), category: maybe(id('Only connections of this category, or people, organisations, places and tasks with this label (ids from get_options).')), about: maybe(id('Only events, facts or connections of this person, organisation or place, or tasks of this event or that this person is responsible for.')), open: maybe(yes('Only tasks that are not done yet.')), core: maybe(yes('Only the core members of the address book.')), ...paging }),
    run: (c, i) => {
      need(c, `${areaOfKind(i.kind)}.read`)
      const { doc } = c
      if (i.about) thing(c, i.about, 'read')
      if (i.kind === 'link') {
        const out = page((i.about ? linksOf(doc, i.about, true) : liveLinks(doc, true)).filter((l) => (!i.category || l.category === i.category) && nameOf(c, l.from) && nameOf(c, l.to)), i)
        return { ...out, items: out.items.map((l) => link(c, l)) }
      }
      if (i.kind === 'fact') {
        const out = page(liveFacts(doc).filter((f) => !i.about || f.about.includes(i.about) || f.links.some((l) => l.ids.includes(i.about!))), i)
        return { ...out, items: out.items.map((f) => fact(c, f)) }
      }
      if (i.kind === 'event') {
        const out = page(liveEvents(doc).filter((e) => !i.about || propsOf(e.t).some(([, p]) => propValue(p) === i.about || p.get('place') === i.about || p.get('org') === i.about)).sort((a, b) => (startsAt(b) ?? 0) - (startsAt(a) ?? 0)), i)
        return { ...out, items: out.items.map((e) => event(c, e.id, e.t)) }
      }
      if (i.kind === 'task') {
        const out = page((i.about ? (kindOf(getThing(doc, i.about)) === KIND.event ? tasksOfEvent(doc, i.about) : tasksOfPerson(doc, i.about)) : [...liveTasks(doc)].sort(byDue)).filter((x) => (!i.open || !x.done) && (!i.category || categoriesOf(doc, x.t).some((k) => k.id === i.category))), i)
        return { ...out, items: out.items.map((x) => task(c, x.id, x.t)) }
      }
      const all = liveThings(doc, i.kind).filter(([x, t]) => (!i.core || getRoots(doc).core.has(x)) && (!i.category || categoriesOf(doc, t).some((k) => k.id === i.category)))
      const out = page(all.map(([x]) => ({ id: x, name: nameOf(c, x) })).sort((a, b) => collator.compare(a.name, b.name)), i)
      return { ...out, items: out.items.map((x) => short(c, x.id)) }
    },
  }),
  action({
    name: 'get_options',
    title: 'api.get-options',
    about: 'The lists the address book works with: categories of connections (what connect takes), roles, labels, generations, labels of people, organisations, photos and files (what each can be given to), online services, fields and language levels. Give two people or organisations to get only the connection categories that fit between them.',
    effect: 'read',
    needs: ['lists.read'],
    input: object({ between: maybe(list(id('Id of a person or organisation.'), 'Two ids: only categories that fit from the first to the second.', 2)) }),
    run: (c, i) => {
      const { doc } = c
      if (i.between) {
        if (i.between.length !== 2) throw bad('"between" needs two ids')
        const [a, b] = i.between.map((x) => thing(c, x, 'read', PEOPLE))
        return { connectionCategories: fittingCategories(doc, endKindOf(a), endKindOf(b)).map((x) => category(c, x)) }
      }
      const known = (key: string, labels: string[] = []) => [...new Set([...labels, ...storedLabels(doc, key)])]
      const fields = (kind: string) => Object.values(fieldsFor(kind)).filter((f) => !['org', 'title'].includes(f.key)).map((f) => filled({ key: f.key, name: f.label, labels: f.labels && known(f.key, f.key === 'adr' && kind === KIND.person ? [] : f.labels) }))
      return {
        connectionCategories: liveCategories(doc).map((x) => category(c, x)),
        connectionCategoryTypes: CATEGORY_TYPES,
        roles: orgRoles(doc).map((r) => filled({ id: r.id, name: r.label, type: r.type?.key, used: r.links.length })),
        roleTypes: ROLE_TYPE_GROUPS.flatMap((g) => g.items.map((x) => ({ key: x.key, name: x.label }))),
        labels: orgCategories(doc).map((x) => ({ id: x.id, name: x.label, ...looks(x), usedFor: x.uses, ...(x.front ? { front: true } : {}), ...(x.guide ? { type: x.guide } : {}) })),
        addressLabels: personLabels(doc).filter((l) => l.label).map((l) => filled({ id: l.id, name: l.label, ...looks(l), type: l.type })),
        onlineServices: liveSocialServices(doc),
        generations: namedGenerations(doc).map((g) => filled({ id: g.id, name: g.label, from: g.from, to: g.to })),
        personFields: fields(KIND.person),
        organisationFields: fields(KIND.org),
        languageLevels: LEVELS.map((l) => ({ key: l.key, name: l.label })),
        eventTypes: EVENT_TYPES.map((x) => ({ key: x.value || 'event', name: x.label })),
      }
    },
  }),
  action({
    name: 'get_family',
    title: 'api.family',
    about: 'The family of a person as data for a family tree: everybody related by blood or marriage, with what they are to the person, their parents, partners, birth and death.',
    effect: 'read',
    needs: ['people.read', 'links.read', 'fields.read'],
    input: object({ id: id('Id of the person.') }),
    run: (c, i) => {
      thing(c, i.id, 'read', [KIND.person])
      const parents = parentsByChild(c.doc)
      const members = [...new Set([i.id, ...familyMembers(c.doc, i.id)])]
      return {
        of: ref(c, i.id),
        members: members.map((x) => {
          const t = getThing(c.doc, x), date = (label: string) => dateWithLabel(t, label)?.[1]
          return filled({
            ...ref(c, x),
            is: x === i.id ? undefined : kinName(c.doc, x, i.id),
            parents: [...(parents.get(x) ?? [])],
            partners: linksOf(c.doc, x).filter((l) => categoryOf(c.doc, l.category).type === 'couple').map((l) => link(c, l, x)),
            siblings: linksOf(c.doc, x).filter((l) => categoryOf(c.doc, l.category).type === 'sibling').map((l) => (l.from === x ? l.to : l.from)),
            born: date('Geburtstag') && propValue(date('Geburtstag')!),
            birthYear: birthYear(c.doc, x),
            died: date('Todestag') && propValue(date('Todestag')!),
          })
        }),
      }
    },
  }),
  action({
    name: 'get_relation',
    title: 'api.relation',
    about: 'How two people or organisations belong together: kinship, direct connections, the shortest way over others, and what they share (organisations, photos, events).',
    effect: 'read',
    needs: ['people.read', 'orgs.read', 'links.read'],
    input: object({ a: id('The first.'), b: id('The second.') }),
    run: async (c, { a, b }) => {
      const kinds = [a, b].map((x) => kindOf(thing(c, x, 'read', PEOPLE))), { doc } = c
      const r = kinds.every((k) => k === KIND.person) ? relationOf(doc, a, b) : undefined
      const name = r && ('name' in r ? r.name : r.kind === 'unknown' ? undefined : r.kind)
      const way = shortestPath(adjacency(liveLinks(doc).map((l) => ({ a: l.from, b: l.to }))), a, b)
      const all = kinds[0] === KIND.person ? await visibleMedia(c) : []
      const shared = relevantPeople(doc, a, all.filter((m) => m.links.some((l) => l.thing === a))).find((x) => x.id === b)?.together
      return filled({
        a: ref(c, a),
        b: ref(c, b),
        kinship: name && `${nameOf(c, a)}: ${name} (${nameOf(c, b)})`,
        kinshipSteps: r?.kind === 'far' ? r.steps.map((s) => `${nameOf(c, s.from)}: ${stepText(s)} ${nameOf(c, s.to)}`) : undefined,
        connections: linksBetween(doc, a, b).map((l) => link(c, l)),
        shortestWay: way && refs(c, way),
        shared: shared && filled({ organisations: refs(c, shared.orgs), photos: shared.photos, events: c.may('events.read') ? shared.events : undefined }),
      })
    },
  }),
  action({
    name: 'get_duplicates',
    title: 'api.duplicates',
    about: 'People, organisations and things that are probably there more than once, the surest first, with how sure that is (percent) and why. Below 90 percent ask the person before merging them with merge; if they are not the same, say so with not_duplicates.',
    effect: 'read',
    needs: ['people.read', 'orgs.read', 'lists.read', 'fields.read', 'links.read'],
    input: object(paging),
    run: (c, i) => page(duplicates(c.doc).found.map((d) => ({ entries: d.ids.map((x) => short(c, x)), percent: Math.round(d.score * 100), because: d.reasons.map((r) => ({ what: r.what, values: r.values, same: r.same === 1 ? 'yes' : r.same ? 'similar' : 'no' })) })), i),
  }),
  action({
    name: 'get_notifications',
    title: 'api.notifications',
    about: 'Everything the app suggests to tidy up, the newest first: entries that are probably there twice (double), connections between relatives (kin) and organisations (org) that say too little or that others already say (saidAlready), two spellings of probably the same street, town or state, and places with a label, note or position that no address lies in any more (place), files with several identical originals (copies), and photos of which the same picture elsewhere knows the date better (date). Solve them with merge, merge_places, change_connection, delete, remove_original or change_media once the person agrees, or let them go with answer_notification. "past": what was skipped or done instead, by whom and when.',
    effect: 'read',
    needs: ['people.read', 'orgs.read', 'lists.read', 'fields.read', 'links.read', 'photos.read', 'videos.read', 'files.read'],
    input: object({ about: maybe(oneOf(SORTS, 'Only these.')), past: maybe(yes('What was answered already.')), ...paging }),
    run: async (c, i) => {
      const about = (ids: string[]) => endsOf(c.doc, ids).map((x) => short(c, x))
      if (i.past) return page(pastItems(c.doc).filter((p) => !i.about || p.sort === i.about).map((p) => filled({ notification: p.key, about: p.sort, answer: p.how, by: p.by && whoName(c.doc, p.by), at: iso(p.at), entries: about(p.ids) })), i)
      const all = await visibleMedia(c), of = new Map(all.map((m) => [m.id, m])), dated = (await c.library.dated()).flatMap(([x, from]): [Media, string][] => (of.has(x) && of.has(from) ? [[of.get(x)!, from]] : []))
      const items = openItems(c.doc, [...tidyBook(c.doc), ...tidyFiles(c.doc, all.filter(spare), dated)]).filter((x) => (!i.about || x.sort === i.about) && (x.sort !== 'place' || c.may('places.read')))
      const spelt = (k: KnownPart) => filled({ id: keptPlace(c.doc, k.part)?.id, level: k.part.facet, name: partTitle(k.part), address: k.part.parts, addresses: k.n })
      const out = page(items, i)
      return {
        ...out,
        items: out.items.map((x) => {
          const m = of.get(x.ids[0]), hint = x.sort === 'date' && dateHint(m!, [m!, of.get(x.ids[1])!])
          return filled({
            notification: x.key,
            about: x.sort,
            since: iso(x.since),
            entries: m ? undefined : about(x.ids),
            connection: x.sort === 'kin' || x.sort === 'org' ? x.ids[0] : undefined,
            saidAlready: x.twice,
            // the first is the spelling more addresses use: what merge_places takes as "into"
            places: x.twins && [spelt(x.twins.keep), spelt(x.twins.other)],
            percent: x.double && Math.round(x.double.score * 100),
            file: m && medium(c, m),
            suggested: x.sort === 'place' ? (x.twins ? 'merge_places' : 'delete') : x.sort === 'copies' ? filled({ original: spare(m!)!.id || 'first', name: spare(m!)!.name }) : hint ? filled({ value: hint.date.value, approx: hint.date.approx, from: hint.photo.id }) : undefined,
          })
        }),
      }
    },
  }),
  action({
    name: 'get_related_people',
    title: 'api.related-people',
    about: 'People who have most in common with a person without necessarily being connected: shared organisations, photos and events.',
    effect: 'read',
    needs: ['people.read', 'orgs.read', 'links.read', 'events.read'],
    input: object({ id: id('Id of the person.') }),
    run: async (c, i) => {
      thing(c, i.id, 'read', [KIND.person])
      const all = (await visibleMedia(c)).filter((m) => m.links.some((l) => l.thing === i.id))
      return { people: relevantPeople(c.doc, i.id, all, undefined, matters(c.doc, c.user).of).map((x) => ({ ...ref(c, x.id), because: togetherText(c.doc, i.id, x.id, x.together) })) }
    },
  }),
  action({
    name: 'get_life',
    title: 'api.life',
    about: "A person's life story and places in order: where they live and work now, birth and death, every home, job and membership (newest first), and what else ties them to places, by the label of the address (visited, want to go, own labels) with the towns, those they were in longest first.",
    effect: 'read',
    needs: ['people.read', 'fields.read', 'links.read', 'orgs.read'],
    input: object({ id: id('Id of the person.') }),
    run: (c, i) => {
      thing(c, i.id, 'read', [KIND.person])
      const life = lifeOf(c.doc, i.id)
      const entry = (e: LifeEntry) => {
        const { title, what, where } = lifeText(c.doc, e)
        return filled({ kind: e.kind, field: e.link ? undefined : e.id, connection: e.link?.id, org: e.org, title, what, town: where || (e.org ? '' : title), period: e.period, now: e.now })
      }
      return filled({
        home: life.home && entry(life.home),
        work: life.work.map(entry),
        born: life.born && entry(life.born),
        died: life.died && entry(life.died),
        story: life.cv.map(entry),
        places: life.groups.map((g) => ({ label: g.label, towns: g.towns, entries: g.entries.map(entry) })),
      })
    },
  }),
  action({
    name: 'get_org_chart',
    title: 'api.org-chart',
    about: 'An organisation as data for an organisation chart: the organisations above and below it, with everybody in them and their roles.',
    effect: 'read',
    needs: ['orgs.read', 'people.read', 'links.read'],
    input: object({ id: id('Id of the organisation.'), former: maybe(yes('Also what has ended.')) }),
    run: (c, i) => {
      thing(c, i.id, 'read', [KIND.org])
      const above = orgsAbove(c.doc, i.id, i.former), below = orgsBelow(c.doc, i.id, i.former)
      return {
        of: ref(c, i.id),
        above: refs(c, above),
        organisations: [i.id, ...below].map((x) => ({
          ...ref(c, x),
          partOf: (orgStructure(c.doc).above.get(x) ?? []).map((s) => s.id),
          people: linksOf(c.doc, x).filter((l) => kindOf(getThing(c.doc, l.from === x ? l.to : l.from)) === KIND.person).map((l) => link(c, l, x)).filter((l) => i.former || !l.ended),
        })),
      }
    },
  }),
  action({
    name: 'get_calendar',
    title: 'api.calendar',
    about: 'What is on between two days: events, birthdays and other yearly days, public holidays, and facts with a time.',
    effect: 'read',
    needs: ['events.read'],
    input: object({ from: text('First day, like "2026-01-01".', { pattern: String.raw`^\d{4}-\d{2}-\d{2}$` }), to: text('Last day.', { pattern: String.raw`^\d{4}-\d{2}-\d{2}$` }), holidays: maybe(yes('Also public holidays.')) }),
    run: (c, { from, to, holidays }) => {
      const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4))
      if (from > to || years > 10) throw bad('"to" must be after "from", at most 10 years')
      const first = Date.parse(`${from}T00:00`), last = Date.parse(`${to}T23:59`)
      const span = Array.from({ length: years + 1 }, (_, n) => Number(from.slice(0, 4)) + n)
      const on = (e: EventInfo) => {
        const a = startsAt(e)
        if (a === null) return false
        if (isYearly(e.t)) {
          const day = splitWhen(e.start || e.end).date.slice(4)
          return span.some((y) => `${y}${day}` >= from && `${y}${day}` <= to && `${y}` >= e.start.slice(0, 4))
        }
        const days = firstAndLastDay(e)
        if (days) return days[0] <= to && days[1] >= from
        const end = startsAt({ ...e, start: e.end }) ?? a
        return a <= last && Math.max(a, end) >= first
      }
      return filled({
        events: liveEvents(c.doc).filter(on).sort((a, b) => startsAt(a)! - startsAt(b)!).map((e) => event(c, e.id, e.t)),
        specialDays: c.may('people.read') && c.may('fields.read') ? span.flatMap((y) => specialDaysOf(c.doc, y)).filter((d) => d.start >= from && d.start <= to && (d.kind !== 'anniversary' || c.may('links.read'))).sort((a, b) => a.start.localeCompare(b.start)).map((d) => ({ date: d.start, kind: d.kind, title: d.title, what: dayText(c.doc, d.what), who: refs(c, d.who) })) : undefined,
        holidays: holidays ? holidaysIn(c.doc, from, to).map((h) => filled({ date: h.date, name: h.name, holiday: h.original?.name ?? h.name, places: h.places })) : undefined,
        facts: c.may('facts.read') ? liveFacts(c.doc).filter((f) => f.start && startsAt({ start: f.start, end: f.end, startApprox: '', endApprox: '' })! <= last && (startsAt({ start: f.end || f.start, end: '', startApprox: '', endApprox: '' }) ?? 0) >= first).map((f) => fact(c, f)) : undefined,
      })
    },
  }),
  action({
    name: 'get_statistics',
    title: 'api.statistics',
    about: 'The numbers behind the statistics views: counts, connections per category, degrees of separation, how much is known, ages, generations, names, languages and where people live. Long lists of ids are given as their number.',
    effect: 'read',
    needs: ['people.read', 'orgs.read', 'links.read', 'fields.read'],
    input: object({}),
    run: (c) => counted({ network: computeStats(c.doc), people: computeDashboard(c.doc) }),
  }),
  action({
    name: 'ask_facts',
    title: 'api.ask-facts',
    about: 'Finds facts that answer a short German question such as "Wer mag Oliven?", or that contain all given words. For anything more, read the facts with list or get and work it out yourself.',
    effect: 'read',
    needs: ['facts.read', 'people.read'],
    input: object({ question: text('The question or words.', { minLength: 1 }) }),
    run: (c, i) => {
      const r = askFacts(c.doc, i.question, c.user)
      return { people: refs(c, r.people), facts: r.facts.slice(0, 200).map((f) => fact(c, f)) }
    },
  }),
  action({
    name: 'get_trash',
    title: 'api.trash',
    about: 'What was deleted, newest first; restore brings it back.',
    effect: 'read',
    needs: [],
    input: object(paging),
    run: async (c, i) => {
      const things = [...getRoots(c.doc).things].filter(([, t]) => t.get('deletedAt') && !t.get('mergedInto') && c.may(`${areaOf(t)}.read`) && nameOf(c, t._item!.parentSub!)).map(([x, t]) => ({ ...ref(c, x), at: Number(t.get('deletedAt')), by: whoName(c.doc, t.get('deletedBy')) }))
      const files = (await c.library.all()).filter((m) => m.deletedAt && !m.purged && sees(c, m)).map((m) => ({ id: m.id, kind: 'media', name: mediaName(m), at: m.deletedAt!, by: '' }))
      const out = page([...things, ...files].sort((a, b) => b.at - a.at), i)
      return { ...out, items: out.items.map(({ at, ...x }) => filled({ ...x, deleted: iso(at) })) }
    },
  }),
  action({
    name: 'export',
    title: 'api.export',
    about: 'Exports people and organisations as data: "vcard" (for contacts apps) or "json" (everything known about them, readable). Without ids: all of them, in pages.',
    effect: 'read',
    needs: ['export.read', 'people.read', 'orgs.read', 'fields.read', 'links.read'],
    input: object({ format: oneOf(['json', 'vcard'], 'Which form.'), ids: maybe(list(id('Id of a person or organisation.'), 'Only these.', 500)), ...paging }),
    run: async (c, i) => {
      const all = i.ids ?? [...liveThings(c.doc, KIND.person), ...liveThings(c.doc, KIND.org)].map(([x]) => x)
      const out = page(all, { limit: 100, ...i }), { items, ...rest } = out
      const things = items.map((x) => [x, thing(c, x, 'read', PEOPLE)] as const)
      return i.format === 'vcard' ? { ...rest, vcard: exportVCards(c.doc, items) } : { ...rest, items: await Promise.all(things.map(([x, t]) => everything(c, x, t))) }
    },
  }),
  action({
    name: 'list_media',
    title: 'api.list-media',
    about: 'Photos, videos, documents, tables and recordings of the library, newest first, with who and what is on them.',
    effect: 'read',
    needs: [],
    input: object({ shows: maybe(id('Only those that show or belong to this person, organisation, place, event or thing.')), madeBy: maybe(id('Only those made by this person.')), askMaker: maybe(yes('True: only those the app asks about: "maybeMadeBy" probably made it, as learned from the others ("maybeBecause": their "camera", a "selfie", or the "look" of it), or only added it. The person answers, not you; write it down with change_media, "makerIs" or for many at once "madeBy" and "notMadeBy".')), query: maybe(text('Words in the name, in what is noted on it, or one of its labels.')), label: maybe(id('Only those with this label (ids from get_options).')), color: maybe(text('Only those with this colour or one that is very close, like "#ffcc00".', { pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' })), area: maybe(oneOf(['photos', 'videos', 'files'], 'Only these.')), isNote: maybe(yes('True: only notes; false: everything else.')), ...paging }),
    run: async (c, i) => {
      const q = fold(i.query ?? '').split(/\s+/).filter(Boolean)
      const noted = new Map<string, string[]>()
      if (q.length)
        for (const n of await c.library.all())
          if (n.props.comment && !n.deletedAt && !n.purged) noted.set(n.props.comment.on, [...(noted.get(n.props.comment.on) ?? []), ...((await c.library.text(n.id)) ?? []).map((p) => p.text)])
      const guesses = i.askMaker ? await guessesFor(c) : undefined
      const all = (await visibleMedia(c)).filter((m) => (i.isNote === undefined || isNote(m) === i.isNote) && (!i.area || areaOfMedia(m) === i.area) && (!i.shows || m.links.some((l) => l.thing === i.shows)) && (!i.madeBy || m.props.madeBy?.includes(i.madeBy)) && (!guesses || guesses.has(m.id)) && (!i.label || labelsOn(c.doc, m).some((l) => l.id === i.label)) && (!i.color || hasColor(m.props.colors, parseColor(i.color)!)) && q.every((w) => fold([m.name, m.props.title, ...(noted.get(m.id) ?? []), ...labelsOn(c.doc, m).map((l) => l.label)].join(' ')).includes(w)))
      const out = page(all.sort((a, b) => sortTime(b) - sortTime(a)), i)
      return { ...out, items: out.items.map((m) => medium(c, m, false, guesses?.get(m.id))) }
    },
  }),
  action({
    name: 'get_media',
    title: 'api.get-media',
    about: 'One photo, video or file with all its details. "text": what is written or said in it, page by page; in pictures and videos line by line with "where" it is (left, top, width and height in percent), in videos also from which "second" "until" when it can be read, and as "said" what is spoken. A very long text comes in parts: "next" is where to go on ("from"). "picture": also the picture itself, so that you can look at it.',
    effect: 'read',
    needs: [],
    input: object({ id: id('Id of the photo or file.'), with: maybe(oneOf(['details', 'text', 'picture', 'camera-data', 'versions'], 'What to give besides the details. "versions": what a text said before, the newest first.')), from: maybe(whole('Of a very long text: the "next" of the answer before.', 0, 1_000_000)) }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'read'), said = (await visibleMedia(c)).filter((x) => x.props.transcriptOf === m.id), all = { ...medium(c, m, true, hasPicture(m) && !m.props.madeBy?.length ? (await guessesFor(c)).get(m.id) : undefined), ...(said.length ? { transcripts: said.map((x) => x.id) } : {}) }
      if (i.with === 'camera-data') return { ...all, tags: await c.library.exif(m.id) }
      if (i.with === 'text') {
        const read = await c.library.text(m.id), heard = said[0] ? await c.library.text(said[0].id) : null, parts = read ?? heard
        // what is read for the search is in pieces
        const own = (isCode(m) ? !m.props.written : !parts && /^text\//.test(m.mime)) && m.size < 500_000 ? await c.library.data(m, 'original').catch(() => null) : null
        const from = i.from ?? 0
        let to = from
        for (let size = 0; parts && to < parts.length && (to === from || size + parts[to].text.length <= AT_ONCE); to++) size += parts[to].text.length
        return { ...all, ...(!own && parts && to < parts.length ? { next: to } : {}), text: own ? [{ text: decode(own.data) }] : (parts?.slice(from, to).map((p) => filled({ text: p.text, page: p.page, second: p.start, until: p.end, speaker: p.speaker, where: p.at })) ?? 'Nothing was read in it yet.'), ...(read && heard ? { said: heard.map((p) => filled({ text: p.text, second: p.start, speaker: p.speaker })) } : {}) }
      }
      if (i.with === 'versions') return { ...all, versions: (await c.library.versions(m.id)).map((v) => ({ written: iso(v.at), by: whoName(c.doc, v.by), text: v.text })) }
      const picture = i.with === 'picture' && (await c.library.data(m, 1600))
      return picture ? new WithPicture(all, picture) : all
    },
  }),
  action({
    name: 'get_stack',
    title: 'api.get-stack',
    about: 'The photos that lie on one stack with a photo: the same picture more than once (RAW and JPEG, copies, other colours) and several tries in a row, the front one first. Each is an entry of its own. "betterDate": when another file of the same picture says it was taken, probably rightly; take it over with change_media only if the person agrees.',
    effect: 'read',
    needs: ['photos.read'],
    input: object({ id: id('Id of the photo.') }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'read'), all = await visibleMedia(c), stack = stackAround(m, all), hint = dateHint(m, stack)
      const by = byRank(new Set(frontLabels(c.doc))), rank = (x: Media) => ({ id: x.id, labels: [...labelIds(x).keys()], info: infoOf(x), at: sortTime(x) })
      return filled({ id: m.id, betterDate: hint && filled({ value: hint.date.value, approx: hint.date.approx, from: hint.photo.id }), items: stack.sort((a, b) => by(rank(a), rank(b))).map((x) => medium(c, x)) })
    },
  }),
  action({
    name: 'get_stacks',
    title: 'api.get-stacks',
    about: 'The gallery as it is shown: photos and videos on stacks, and those in smaller ones. They follow from the events, from recipes and guides with photos, and from when and where the photos were taken; nothing is stored. Without "stack" the whole gallery, with it what lies in that one, the newest first. "kind": event, doc (a recipe or guide), trip, day, part (of a day), month, year, type (kind of file), label, match (what belongs together). "by": what the stacks are made by; with "labels" and "match" the same photo can lie in several. "files": of all files, documents and recordings too, instead of the gallery. Nearly equal photos (get_stack) are listed one by one.',
    effect: 'read',
    needs: ['photos.read', 'videos.read'],
    input: object({ stack: maybe(text('"stack" of an entry of this list, to look into that one; "by" and "files" are not needed then.', { maxLength: 400 })), by: maybe(oneOf(PILES_BY, 'What the stacks are made by: date (events, trips, days; the default), type (kind of file), labels, match (everything known is compared: titles, labels, places, who is on it, what mentions it).')), files: maybe(yes('All files, not only photos and videos.')), flat: maybe(yes('Only the photos and files, without the stacks they lie on.')), ...paging }),
    run: async (c, i) => {
      const scope: Scope = i.stack ? scopeOf(i.stack) : { files: !!i.files, by: i.by ?? 'date' }
      if (scope.files) need(c, 'files.read')
      const all = new Map((await visibleMedia(c)).map((m) => [m.id, m]))
      const ask = pilesAsk(c.doc), items = await c.library.piles({ ...scope, ...ask, events: c.may('events.read') ? ask.events : [], front: frontLabels(c.doc) }), open = i.stack ? findPile(items, i.stack) : undefined
      if (i.stack && !open) throw bad('There is no such stack')
      const knows: Knows = { file: (id) => all.get(id), sees: (id) => {
        const t = getThing(c.doc, id)
        return !!t && c.may(`${areaOf(t)}.read`)
      } }
      const inside = open?.items ?? items, out = page<string | Pile>((i.flat ? flat(inside) : inside).filter((x) => typeof x !== 'string' || all.has(x)), i)
      const names = pileNames(c.doc, inside.filter((x): x is Pile => typeof x !== 'string'), knows)
      return {
        ...out,
        items: out.items.map((x) => {
          if (typeof x === 'string') return medium(c, all.get(x)!)
          const kind = pileKind(x.id), { title, sub } = names.get(x.id)!, about = pileOf(x.id)
          // what a document is called is only for those who may read it
          const known = kind !== 'doc' || all.has(about)
          return filled({ stack: x.id, kind: kind === 'bit' ? 'part' : kind, name: known ? title : undefined, about: sub, event: kind === 'event' ? about : undefined, label: kind === 'label' ? about : undefined, document: kind === 'doc' && known ? about : undefined, from: clock(x.from), to: clock(x.to), photos: flat([x]).length, front: x.cover[0] })
        }),
      }
    },
  }),
  action({
    name: 'get_similar',
    title: 'api.get-similar',
    about: 'Photos and videos that are similar to one, the most similar first: by who and what is on them, where and when they were taken and what they look like; what is rare counts more. Those in one stack with it are left out (get_stack).',
    effect: 'read',
    needs: ['photos.read'],
    input: object({ id: id('Id of the photo or video.'), ...paging }),
    run: async (c, i) => {
      const m = await media(c, i.id, 'read'), all = (await visibleMedia(c)).filter(hasPicture)
      const out = page(similarAmong(likeOf(m), all, new Set([m.id, ...stackAround(m, all).map((x) => x.id)])), i)
      return { ...out, items: out.items.map((x) => medium(c, x)) }
    },
  }),
]

/** As a photo says it: the time on the clock there. */
const clock = (at: number) => {
  const t = new Date(at)
  return new Date(at - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
/** Not in the trash and readable, with the ids of those merged into others brought up to date. */
/** Who probably took each photo and video of which nobody said so (makers.ts), by its id. */
export async function guessesFor(c: Context): Promise<Map<string, MakerGuess>> {
  return new Map(guessMakersOf(await visibleMedia(c), new Map(mergedIds(c.doc))).filter((g) => g.by.some((x) => !isDeleted(getThing(c.doc, x)))).map((g) => [g.id, g]))
}
export async function visibleMedia(c: Context) {
  return (await c.library.all()).filter((m) => !m.deletedAt && !m.purged && sees(c, m)).map((m) => ({ ...m, links: m.links.map((l) => ({ ...l, thing: resolve(c, l.thing) })) }))
}
const resolve = (c: Context, x: string): string => {
  const to = getThing(c.doc, x)?.get('mergedInto')
  return typeof to === 'string' ? to : x
}

/** Who is behind a number is only said for small ones: "list" has them all. */
const counted = (v: unknown): unknown =>
  Array.isArray(v) ? (v.length > 30 && v.every((x) => typeof x === 'string') ? v.length : v.map(counted)) : v instanceof Set ? counted([...v]) : v && typeof v === 'object' ? Object.fromEntries((v instanceof Map ? [...v] : Object.entries(v)).map(([k, x]) => [k, counted(x)])) : v
