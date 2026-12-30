import { tr } from '@/i18n'
import { ArrowUpDown, Building, CalendarDays, EyeOff, Files, Images, Lightbulb, Link, MapPin, MessageSquareText, Settings2, Star, Tag, Trash, UserX, Users } from '@/components/icons'
import { useCallback, useMemo, type ReactNode } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { addToken, LOOSE, VIEW_FILTERS, type Filter, type Sort, type Token, type ViewFilter } from '@/model/filter'
import { hasCore, possible, possibleOnMedia, trashFull } from '@/model/filterChoices'
import { liveFacts, topics } from '@/model/facts'
import { areasOfFile, isDocument, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { labelId } from '@/model/mediaLabels'
import { useLabelCounts } from '@/model/mediaMany'
import { files as allFiles, notes, recipes } from '@/model/documents'
import { hasAll, library, useMediaVersion } from '@/model/mediaStore'
import { areaName } from '@/model/areaNames'
import { areasIn } from '@/model/areas/list'
import { areasOf, liveCategories, liveThings } from '@/model/ops'
import { livePlaces, orgCategories } from '@/model/places'
import { KIND } from '@/model/schema'
import { tokenFor } from '@/model/search'
import type { SearchKind } from '@/model/searchLanguage'
import { KIND_NAMES } from '@/model/searchSays'
import { AreaSign } from './AreaSign'
import { LABELS, withoutTag, type Choice, type Entry } from './Choices'
import { RightIcon } from './AreaLine'
import { LinkMark, Mark } from './Mark'

/** Where a view puts what it can show and hide (FilterOptions, Search.tsx). `options`: there is a view that has some, and what they are called. */
export const useSlot = create<{ el: HTMLElement | null; options: string | null; /** desktop: the window at the search of the view is open */ open: boolean }>(() => ({ el: null, options: null, open: false }))
const setSlot = (el: HTMLElement | null) => useSlot.setState({ el })
export const OptionsSlot = () => <div ref={setSlot} className="grid gap-3 px-1.5 pb-1.5 empty:hidden" />

export const SORTS: Record<Sort, string> = { relevant: tr('search.relevant'), name: tr('common.first-name'), familyName: tr('common.last-name'), updated: tr('search.last-changed'), created: tr('search.last-added') }

const KINDS: [SearchKind, ReactNode][] = [['person', <Users />], ['org', <Building />], ['place', <MapPin />], ['photo', <Images />], ['document', <Files />], ['event', <CalendarDays />], ['fact', <MessageSquareText />], ['topic', <Lightbulb />]]
const isPhoto = (m: Media) => !isDocument(m)
const NONE: Media[] = []

/** What the open view, or the list next to it, can be narrowed down by right now, for the window at the search. */
export function useViewChoices(): Entry[] {
  const { doc, filter, setFilter, view, setView, side, mainView, compact } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const here = side === 'list' ? 'list' : mainView, can = (f: ViewFilter) => VIEW_FILTERS[here].includes(f)
  const trash = view === 'trash', options = useSlot((s) => s.options)
  const ofMedia = here === 'photos' || here === 'documents' || here === 'recipes' || here === 'notes'
  // what is typed has no say in it
  const { tokens, categories, coreOnly, showOrgs, sort } = filter
  const plain = useMemo<Filter>(() => ({ query: '', tokens, categories, coreOnly, showOrgs, sort }), [tokens, categories, coreOnly, showOrgs, sort])
  const things = useMemo(
    () => (can('core') && !ofMedia ? possible(doc, plain, { trash }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, version, plain, trash, here],
  )
  const files = useMemo(() => {
    if (!ofMedia && here !== 'map') return NONE
    const list = here === 'notes' ? notes(trash) : here === 'recipes' ? recipes() : here === 'documents' ? allFiles(trash) : allFiles(trash).filter(isPhoto)
    // not all are in memory: then only the labels are counted, over all of them
    return hasAll() ? filteredMedia(doc, plain, list) : list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, media, plain, trash, here])
  const on = useMemo(() => (ofMedia ? possibleOnMedia(doc, files) : null), [doc, files, ofMedia])
  const mediaLabels = useLabelCounts(doc, useCallback(() => files, [files]), files !== NONE && !trash && here !== 'recipes' && here !== 'notes')

  // the areas that have something in them (in the library: of what is listed), when there are several
  const areas = useMemo(() => {
    const mine = areasIn(doc), full = new Set<string>()
    if (mine.length > 1) {
      if (ofMedia) for (const m of files) for (const a of areasOfFile(m)) full.add(a)
      else for (const [, t] of liveThings(doc)) for (const a of areasOf(t)) full.add(a)
    }
    return full.size > 1 ? mine.filter((a) => full.has(a.id)) : []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, ofMedia, files])

  const add = (t: Token) => () => setFilter({ ...addToken(filter, t), query: withoutTag(filter.query) })
  const has = (t: Token) => tokens.some((x) => x.k === t.k && x.id === t.id)
  const kind = (id: string, label: string, icon: ReactNode, n?: number): Entry[] => (has({ k: 'kind', id }) ? [] : [{ key: id, label, icon, n, onPick: add({ k: 'kind', id }) }])
  const out: Entry[] = []
  /** Only this area: one at a time. */
  const inAreas = (): Entry[] => {
    const isArea = (t: Token) => t.k === 'query' && /^area:\S+$/.test(t.id)
    const list = areas.map((a) => ({ a, t: tokenFor(doc, { key: 'area', values: [a.id] }) })).filter(({ t }) => !has(t))
    if (!list.length) return []
    return [{ key: 'areas', label: tr('areas.title'), icon: <AreaSign colors={areas.slice(0, 3).map((a) => a.color)} size="md" />, list: list.map(({ a, t }) => ({ key: a.id, label: areaName(doc, a), icon: <AreaSign colors={[a.color]} size="md" />, extra: a.right && <RightIcon right={a.right} />, onPick: () => setFilter({ ...addToken({ ...filter, tokens: tokens.filter((x) => !isArea(x)) }, t), query: withoutTag(filter.query) }) })) }]
  }

  if (here === 'search') {
    const there: Partial<Record<SearchKind, boolean>> = { person: !!liveThings(doc, KIND.person).length, org: !!liveThings(doc, KIND.org).length, place: !!livePlaces(doc).length, photo: library().live.some(isPhoto), document: library().live.some(isDocument), event: !!liveThings(doc, KIND.event).length, fact: !!liveFacts(doc).length, topic: !!topics(doc).length }
    return [...KINDS.filter(([k]) => there[k]).map(([k, icon]) => ({ key: k, label: KIND_NAMES[k], icon, onPick: add(tokenFor(doc, { key: 'kind', values: [k] })) })), ...inAreas()]
  }

  // the graph has organisations only when they are switched on, or asked for
  const onlyPeople = here === 'graph' && !showOrgs
  if (things && can('person') && things.persons) out.push(...(onlyPeople ? [] : kind(KIND.person, tr('common.persons'), <Users />, things.persons)), ...kind(KIND.org, tr('common.orgs'), <Building />, things.orgs))
  if (on && !trash) {
    if (on.persons) out.push(...kind(KIND.person, tr('common.persons'), <Users />))
    if (on.orgs) out.push(...kind(KIND.org, tr('common.orgs'), <Building />))
    if (here === 'photos' && on.loose) out.push(...kind(LOOSE, tr('filter.unassigned'), <UserX />))
  }
  if (can('core') && !coreOnly && (things ? things.core : !trash && hasCore(doc))) out.push({ key: 'core', label: tr('search.core'), icon: <Star />, n: things?.core, onPick: () => setFilter({ ...filter, coreOnly: true }) })

  // with them out of the way the library is about photos
  const shots = labelId('screenshot'), shot = orgCategories(doc).find((c) => c.id === shots), without: Token | null = shot ? tokenFor(doc, { not: { key: 'label', values: [shot.name] } }) : null
  if (here === 'photos' && without && mediaLabels.get(shots) && !has(without) && !has({ k: 'orgCategory', id: shots })) out.push({ key: 'no-screenshots', label: tr('filter.no-screenshots'), icon: <EyeOff />, onPick: add(without) })

  const labels = new Map(ofMedia || here === 'map' ? mediaLabels : ['list', 'contacts', 'graph'].includes(here) ? things?.labels : [])
  const listed: Choice[] = orgCategories(doc)
    .filter((c) => labels.get(c.id) && !(here === 'recipes' && c.guide === 'recipe') && !has({ k: 'orgCategory', id: c.id }))
    .map((c) => ({ key: c.id, label: c.label, icon: <Mark mark={c.mark} className="text-base text-foreground" />, n: labels.get(c.id), onPick: add({ k: 'orgCategory', id: c.id }) }))
  if (listed.length) out.push({ key: LABELS, label: tr('common.labels'), icon: <Tag />, list: listed })

  out.push(...inAreas())

  if (can('links') && things?.links.size) {
    const list = liveCategories(doc).filter((c) => things.links.has(c.id)).map((c): Choice => ({ key: c.id, label: c.label, icon: <LinkMark c={c} />, n: things.links.get(c.id), onPick: () => setFilter({ ...filter, categories: [...categories, c.id] }) }))
    out.push({ key: 'links', label: tr('common.connections'), icon: <Link />, list })
  }
  // on desktop it stands at the top of the list (ListPanel)
  if (can('sort') && compact && side === 'main') out.push({ key: 'sort', label: tr('search.list-by'), icon: <ArrowUpDown />, list: (Object.keys(SORTS) as Sort[]).map((x) => ({ key: x, label: SORTS[x], on: x === sort, onPick: () => setFilter({ ...filter, sort: x }) })) })
  if (side === 'main' && options) out.push({ key: 'options', label: options, icon: <Settings2 />, content: <OptionsSlot /> })
  if (can('trash') && !trash && (ofMedia ? library().trash.length > 0 : trashFull(doc))) out.push({ key: 'trash', label: tr('search.trash'), icon: <Trash />, onPick: () => setView('trash') })
  return out
}
