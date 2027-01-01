import { tr } from '@/i18n'
import { CalendarDays, Checklist, Contact, Ellipsis, History, Images, ScanSearch, Lightbulb, Link, ListFilter, MapPin, MessageSquareText, QuestionMark, Search, Stacks, Users, CircleCheck } from '@/components/icons'
import type { Doc } from 'yjs'
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { useApp, type MainView } from '@/context'
import { useAiSearch } from '@/hooks/useAiSearch'
import { useDocVersion } from '@/hooks/useY'
import { findHelp, helpOf } from '@/help'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { eventOf, eventPlace, whenText } from '@/model/events'
import { DEFAULT_SORT, type GridSort } from '@/model/gridOrder'
import { addToken, LOOSE, tokenLabel, type Filter, type MediaRole, type Token } from '@/model/filter'
import { isGridView } from '@/model/gridViews'
import { findInGuide } from '@/model/guide'
import { useManyPhotos } from '@/model/mediaMany'
import { hasAll, useMediaVersion, want } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { displayName, getThing, idsOf, isDeleted, kindOf, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { orgCategories, partsText, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { askedBy, asTokens, completions, searchAll, wordsIn, type Found, type Group } from '@/model/search'
import { indexNow, understand } from '@/model/searchMatch'
import { printQuery, type Query, type SearchKind } from '@/model/searchLanguage'
import { sayQuery } from '@/model/searchSays'
import { selectionOf, setLook, useUi, type Recent } from '@/state/ui'
import { LinkMark } from './Mark'
import { ChoiceList, ChoiceLine, Choices, ChoiceTitle, likeTyped, tagIn, type Choice, type Entry } from './Choices'
import { docSub, DocThumb } from './doc/DocThumb'
import { openDocument } from './doc/Documents'
import { goInGuide, readNow, useInGuide } from './doc/guidePages'
import { goDay, useOpenLinked } from './facts/open'
import { FactRow } from './facts/parts'
import { HelpFoot, HelpRow } from './Help'
import { ListRow, RowText } from './ListRow'
import { MAIN_VIEWS } from './MainViewSwitch'
import { Markdown } from './Markdown'
import { MediaCrop } from './photo/MediaView'
import { showPhoto } from './photo/open'
import { chooseFile, PictureIcon } from './photo/pictureSearch'
import { thingSub } from './photo/things'
import { SelectionMark } from './PlaceParts'
import { PlaceSign } from './PlaceSign'
import { ThingAvatar } from './ThingAvatar'
import { useViewChoices } from './viewChoices'
import { PickBadge } from './ViewOptions'

/*
 * What the search finds (model/search.ts): under the field a part of it, on the page of the search
 * (SearchPage.tsx) all of it. Both are the same, only longer or shorter.
 */

/** Whether there are photos or files in the view this search belongs to. */
export function useShowsMedia() {
  const { mainView } = useApp()
  return isGridView(mainView) || ['photos', 'map'].includes(mainView)
}

/** What a view is about: stands higher in the finds while it is open. */
const HERE: Partial<Record<MainView, Group[]>> = { contacts: ['people', 'orgs'], graph: ['people', 'orgs'], tree: ['people'], orgs: ['orgs'], stats: ['people'], map: ['places'], photos: ['photos'], files: ['documents', 'photos'], recipes: ['documents'], notes: ['documents'], events: ['events', 'days'], tasks: ['tasks'], facts: ['facts'], topics: ['topics'] }
/** The view that shows a kind. */
const VIEW_OF: Record<SearchKind, MainView> = { person: 'contacts', org: 'contacts', place: 'map', event: 'events', task: 'tasks', birthday: 'events', anniversary: 'events', death: 'events', holiday: 'events', fact: 'facts', topic: 'topics', photo: 'photos', video: 'photos', audio: 'files', pdf: 'files', table: 'files', text: 'files', note: 'notes', document: 'files' }
/** Where people and organisations are shown too. */
const WITH_PEOPLE: MainView[] = ['contacts', 'graph', 'map', 'stats', 'tree', 'orgs']
/** How the address book, the files … are sorted when that was asked for. */
const SORT_OF: Record<string, GridSort> = { name: { by: 'name', desc: false }, last: { by: 'familyName', desc: false }, changed: { by: 'updated', desc: true }, added: { by: 'created', desc: true }, newest: { by: 'date', desc: true }, oldest: { by: 'date', desc: false }, relevant: DEFAULT_SORT }

// ---------------------------------------------------------------- what was searched for last

const RECENT_KEEP = 12
function remember(r: Recent) {
  const { recent, set } = useUi.getState()
  const key = JSON.stringify(r)
  set({ recent: [r, ...recent.filter((x) => JSON.stringify(x) !== key)].slice(0, RECENT_KEEP) })
}
export const rememberText = (text: string) => text.trim() && remember({ text: text.trim() })

/** Makes filters of a search: for the open view, or the one that shows what is asked for. */
export function useNarrow() {
  const { doc, filter, setFilter, setView, mainView } = useApp()
  return (q: Query | null, plain: string) => {
    const { tokens, sort, trash, core, kinds } = asTokens(doc, q, plain)
    if (trash) setView('trash')
    const views = [...new Set(kinds.map((k) => VIEW_OF[k]))]
    const fits = !views.length || views.every((v) => v === mainView) || (kinds.every((k) => k === KIND.person || k === KIND.org) && WITH_PEOPLE.includes(mainView))
    const view = fits ? mainView : views.length === 1 ? views[0] : 'search'
    // the view shows nothing else anyway
    const same = kinds.length === 1 && (kinds[0] === 'fact' || kinds[0] === 'topic' || (kinds[0] === 'place' && view !== 'search'))
    const kept = same ? tokens.filter((t) => !(t.k === 'query' && t.id === `kind:${kinds[0]}`)) : tokens
    const next: Filter = { ...kept.reduce(addToken, { ...filter, query: '' }), coreOnly: filter.coreOnly || core }
    if (isGridView(view) && sort && SORT_OF[sort]) setLook(view, { sort: SORT_OF[sort] })
    if (view === mainView) return setFilter(next)
    const { go, calendar } = useUi.getState()
    go({ view, filter: next, ...(view === 'photos' ? { photoPage: 'all' as const } : view === 'events' ? { calendar: { ...calendar, mode: 'list' as const } } : {}) })
  }
}
/** Enter: what is typed becomes filters; on the page of the search it stays as it is. */
export function useCommit() {
  const { doc, filter, setFilter, mainView } = useApp()
  const narrow = useNarrow()
  return () => {
    const text = filter.query.trim()
    if (!text) return
    // in a recipe that is open it goes there
    const read = readNow(), [first] = read ? findInGuide(read.guide, text) : []
    if (first) {
      setFilter({ ...filter, query: '' })
      return goInGuide(read!.m.id, first.place)
    }
    rememberText(text)
    if (mainView === 'search') return
    const { q, plain } = understand(doc, text)
    narrow(q, plain)
  }
}

/** Opens a find, or narrows everything down to it. */
function useFind(onDone: () => void) {
  const { doc, select, filter, setFilter, compact, mainView } = useApp()
  const showsMedia = useShowsMedia()
  const narrow = (token: Token) => {
    remember({ token })
    // who made something is only known of photos and files
    if (token.role && !showsMedia && mainView !== 'search') useUi.getState().go({ view: 'photos', photoPage: 'all', filter: addToken(filter, token) })
    else setFilter(addToken(filter, token))
    onDone()
  }
  /** Before something is opened: back leads to the finds again, elsewhere the view is as it was. */
  const leave = () => {
    if (mainView !== 'search') setFilter({ ...filter, query: '' })
    // phone: the photo that was open would lie over it
    if (compact && useUi.getState().openPhoto) useUi.getState().goBack()
  }
  const open = (id: string) => {
    remember({ open: id })
    leave()
    select(selectionOf(kindOf(getThing(doc, id)), id))
    onDone()
  }
  return { narrow, open, leave }
}

// ---------------------------------------------------------------- lines

const tile = 'flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground/5 text-muted-foreground [&_svg]:size-4.5'

export function TokenIcon({ token, size = 36 }: { token: Token; size?: number }) {
  const { doc } = useApp()
  const t = getThing(doc, token.id), kind = kindOf(t)
  const icon = (el: ReactNode) => (
    <span className={tile} style={{ width: size, height: size }}>
      {el}
    </span>
  )
  if (token.k === 'text') return icon(<Search />)
  if (token.k === 'query') return icon(<ListFilter />)
  if (token.k === 'color') return <span className="shrink-0 rounded-full ring-1 ring-foreground/15 ring-inset" style={{ width: size, height: size, background: token.id }} />
  if (token.k === 'kind' && token.id === LOOSE) return icon(<Images />)
  if (token.k === 'kind') return icon(token.id === KIND.org ? <Contact /> : <Users />)
  if (token.k === 'like' || token.k === 'stack') return <PictureIcon id={token.id} size={size} />
  if (token.k === 'pile') return icon(<Stacks />)
  if (token.k === 'area' || (token.k === 'hint' && token.id.startsWith('geo:'))) return icon(<MapPin />)
  if (token.k === 'family') return icon(<Users />)
  if (token.k === 'links') return icon(<Link />)
  if (token.k === 'orgCategory' || kind === KIND.place) return <span className="flex shrink-0 justify-center" style={{ width: size }}><SelectionMark id={token.id} /></span>
  if (kind === KIND.event) return icon(<CalendarDays />)
  if (kind === KIND.task) return icon(<CircleCheck />)
  if (kind === KIND.topic) return icon(<Lightbulb />)
  return <ThingAvatar thing={t} size={size} />
}

/** One line of the finds. `onNarrow`: a button at its end makes a filter of it. */
function Row({ pick, icon, title, sub, active, onClick, onNarrow }: { /** what it stands for, to choose it (model/picks.ts) */ pick?: string; icon: ReactNode; title: ReactNode; sub?: ReactNode; active?: boolean; onClick: () => void; onNarrow?: () => void }) {
  return (
    <div data-pick={pick} className={cn('group/find flex items-center rounded-xl', active ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]')} data-find>
      <button className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2 text-left" onClick={onClick}>
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base leading-5">{title}</span>
          {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
      </button>
      {onNarrow && (
        <IconButton className="mr-1.5" title={tr('common.filter-by-this')} onClick={onNarrow}>
          <ListFilter className="size-4.5" />
        </IconButton>
      )}
    </div>
  )
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="px-1.5 pb-2">
      <div className="flex items-baseline justify-between gap-3 px-2.5 pt-2 pb-1">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {/* on the page of the search each is a card */}
      <div className="group-data-[page]/finds:rounded-2xl group-data-[page]/finds:bg-background group-data-[page]/finds:p-1 group-data-[page]/finds:shadow-xs group-data-[page]/finds:ring-1 group-data-[page]/finds:ring-black/5 dark:group-data-[page]/finds:ring-white/10">{children}</div>
    </section>
  )
}
const actionClass = 'shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground'

function ThingRow({ id, active, onDone }: { id: string; active?: boolean; onDone: () => void }) {
  const { doc } = useApp()
  const { open, narrow } = useFind(onDone)
  const t = getThing(doc, id), kind = kindOf(t)
  if (!t || isDeleted(t)) return null
  const event = kind === KIND.event ? eventOf(id, t) : undefined
  const sub = event ? [whenText(event), eventPlace(t)].filter(Boolean).join(' · ') : kind === KIND.place ? partsText(placeInfo(doc, id, t).parts).replace(/\s*\n\s*/g, ', ') : kind === KIND.topic || kind === KIND.task ? thingSub(doc, id) : kind === KIND.org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t)
  return <Row pick={id} active={active} icon={<TokenIcon token={{ k: 'thing', id }} />} title={kind === KIND.place ? placeTitle(placeInfo(doc, id, t)) : displayName(t)} sub={sub} onClick={() => open(id)} onNarrow={() => narrow({ k: 'thing', id })} />
}

export const tokenKey = (t: Token) => [t.k, t.id, t.role].join()
export const ROLES: { role?: MediaRole; label: string }[] = [{ label: tr('search.seen-or-made') }, { role: 'on', label: tr('search.only-seen') }, { role: 'made', label: tr('search.only-made') }]

const TITLES: Record<Group, string> = { people: tr('common.persons'), orgs: tr('common.orgs'), places: tr('common.places'), photos: tr('common.photos'), documents: tr('common.documents'), events: tr('common.events'), tasks: tr('common.tasks'), facts: tr('common.facts'), topics: tr('common.things'), days: tr('search.days') }

// ---------------------------------------------------------------- before anything is typed

/** The last searches, on this device only. */
export function RecentFinds({ max = Infinity, onDone, onWrite }: { max?: number; onDone: () => void; /** puts it into the field */ onWrite: (text: string) => void }) {
  const { doc } = useApp()
  const { narrow } = useFind(onDone)
  const recent = useUi((u) => u.recent)
  const known = recent.filter((r) => ('open' in r ? !isDeleted(getThing(doc, r.open)) : 'text' in r || ['text', 'kind', 'color', 'query'].includes(r.token.k) || !isDeleted(getThing(doc, r.token.id)))).slice(0, max)
  if (!known.length) return null
  return (
    <Section title={tr('search.recent')} action={<button className={actionClass} onClick={() => useUi.getState().set({ recent: [] })}>{tr('search.recent-clear')}</button>}>
      {known.map((r) => {
        if ('open' in r) return <ThingRow key={r.open} id={r.open} onDone={onDone} />
        const text = 'text' in r ? r.text : r.token.k === 'text' ? r.token.id : ''
        return <Row key={text || tokenKey((r as { token: Token }).token)} icon={text ? <span className={tile}><History /></span> : <TokenIcon token={(r as { token: Token }).token} />} title={text || tokenLabel(doc, (r as { token: Token }).token)} onClick={() => (text ? onWrite(text) : narrow((r as { token: Token }).token))} />
      })}
    </Section>
  )
}

const EXAMPLES = [
  [tr('search.example-with'), tr('search.hint-with')],
  [tr('search.example-where'), tr('search.hint-where')],
  [tr('search.example-when'), tr('search.hint-when')],
  [tr('search.example-birthday'), tr('search.hint-birthday')],
  [tr('search.example-family'), tr('search.hint-family')],
  [tr('search.example-name'), tr('search.hint-name')],
  [tr('search.example-size'), tr('search.hint-size')],
]
const SIGNS = [
  [tr('search.sign-quote-example'), tr('search.sign-quote')],
  [tr('search.sign-not-example'), tr('search.sign-not')],
  [tr('search.sign-or-example'), tr('search.sign-or')],
  [tr('search.sign-label-example'), tr('search.sign-label')],
  [tr('search.sign-near-example'), tr('search.sign-near')],
]
/** What can be typed, as examples: a tap puts one into the field. */
export function SearchHelp({ onWrite }: { onWrite: (text: string) => void }) {
  const { select } = useApp()
  return (
    <>
      {([[tr('search.examples'), EXAMPLES], [tr('search.signs'), SIGNS]] as const).map(([title, list]) => (
        <Section key={title} title={title}>
          {list.map(([example, hint]) => (
            <ListRow key={example} className="rounded-xl" onClick={() => onWrite(example)}>
              <RowText wrap title={example} sub={<span className="whitespace-normal">{hint}</span>} />
            </ListRow>
          ))}
        </Section>
      ))}
      <Section title={tr('help.title')} action={<button className={actionClass} onClick={() => select({ kind: 'help', id: '' })}>{tr('help.all')}</button>}>
        {['search', 'search-language', 'what-it-can'].map((id) => <HelpRow key={id} help={helpOf(id)!} />)}
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- finds

/** What is found for the text in the field, and for its chips on the page of the search. */
function useFound(whole?: Group) {
  const { doc, filter, mainView } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const text = useDeferredValue(filter.query).trim(), page = mainView === 'search'
  const search = (ai: Query | null) => {
    const also = page ? askedBy(doc, filter.tokens) : null
    return text || also ? searchAll(doc, text, { max: page ? 8 : 5, whole, also, ai, here: HERE[mainView] }) : null
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plain = useMemo(() => search(null), [doc, filter, text, version, media, page, whole])
  // older photos: those with these words, and those of whom is meant most likely
  useEffect(() => {
    if (hasAll() || text.length < 3) return
    const words = text.split(/\s+/).filter((w) => w.length > 2)
    for (let i = 0; i < 3; i++) if (words[i]) want({ words: [words[i]] }, `word${i}`)
    for (const [i, id] of [...(plain?.people ?? []), ...(plain?.orgs ?? []), ...(plain?.topics ?? [])].slice(0, 3).entries()) want({ tags: [idsOf(doc, id).map((x) => `on:${x}`)], limit: 200 }, `who${i}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, text, plain])
  const ai = useAiSearch(doc, text, plain)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => (ai ? search(ai) : plain), [plain, ai])
  // the first search has not to wait for the index
  useEffect(() => {
    const t = setTimeout(() => indexNow(doc), 50)
    return () => clearTimeout(t)
  }, [doc, version, media])
  return { text, found, ai }
}

/** What is found in the recipe that is open: a step by its number, every step that needs something, words. A tap goes there. */
function InGuide({ text, onDone }: { text: string; onDone: () => void }) {
  const { filter, setFilter } = useApp(), inside = useInGuide(text)
  if (!inside?.finds.length) return null
  const { m, guide, finds } = inside, recipe = guide.kind === 'recipe', needs = recipe ? tr('guide.ingredients') : tr('guide.material')
  return (
    <Section title={recipe ? tr('guide.in-recipe') : tr('guide.in-howto')}>
      {finds.slice(0, 12).map(({ place, step, title, need, text }) => {
        const no = step && tr('guide.step', { step: step.n }), sub = need && !step ? title : (need?.text ?? text)
        return (
          <Row
            key={place}
            icon={<span className={cn(tile, 'text-base font-semibold tabular-nums')}>{step?.n ?? (need ? <Checklist /> : <Search />)}</span>}
            title={<Markdown text={step ? (step.title ? `${no} · ${step.title}` : no!) : need ? need.text : (title ?? docTitle(m))} />}
            sub={sub || (need && needs) ? <Markdown text={sub || needs} /> : undefined}
            onClick={() => {
              setFilter({ ...filter, query: '' })
              goInGuide(m.id, place)
              onDone()
            }}
          />
        )
      })}
    </Section>
  )
}

/** So many of the last searches stand under the field; the page of the search has all of them. */
const FEW = 3

/** So many filters are offered while one types: who looks for somebody wants to see them, not the filters. */
const SUGGESTED = 3
/** Under the field so many of a kind: of the best one, and of each other when there are several. */
const BEST = 4, OTHERS = 2

/** What scrolls in the window at the field. */
const Scrolls = ({ children }: { children: ReactNode }) => <div data-scrolls className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>

/** Under the field: what the view can be narrowed down by and the last searches, or a part of what is found. */
export function Finds({ onDone, onWrite }: { onDone: () => void; /** the field has another text now */ onWrite: () => void }) {
  const { doc, filter, setFilter, compact } = useApp()
  const { text, found, ai } = useFound()
  const choices = useViewChoices(), tag = tagIn(filter.query), tags = tag ? likeTyped(choices, tag) : []
  const suggested = useSuggested(text, found, choices, onDone)
  /** only filters are shown, although something is typed */
  const [all, setAll] = useState(false)
  if (all && !filter.query.trim()) setAll(false)
  const write = (query: string) => {
    setFilter({ ...filter, query })
    onWrite()
  }
  // a # was typed: the labels there are
  if (tags.length)
    return (
      <Scrolls>
        <div className="grid gap-1 pt-1.5 pb-2.5">
          <ChoiceTitle>{tr('common.labels')}</ChoiceTitle>
          <ChoiceList>{tags.map(({ key, onPick, ...c }) => <ChoiceLine key={key} {...c} onClick={onPick} />)}</ChoiceList>
        </div>
      </Scrolls>
    )
  if (found && all)
    return (
      <>
        <Scrolls>
          <Choices entries={choices} onBack={() => setAll(false)} before={suggested.length > 0 && <ChoiceList>{suggested.map(({ key, onPick, ...c }) => <ChoiceLine key={key} {...c} onClick={onPick} />)}</ChoiceList>} />
        </Scrolls>
        <HelpFoot id="search" />
      </>
    )
  if (found)
    return (
      <>
        <Scrolls>
          {(suggested.length > 0 || choices.length > 0) && (
            // the arrow keys go straight to what is found
            <div data-suggested className="flex gap-1.5 px-2.5 pt-2.5 pb-1" onMouseDown={(e) => e.preventDefault()}>
              {/* one line, so that who is looked for stands right below; more of it to the side */}
              <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain rounded-full pr-4 [mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)] [scrollbar-width:none]">
                {suggested.slice(0, SUGGESTED).map(({ key, icon, label, onPick }) => (
                  <PickBadge key={key} small icon={icon} label={label} onClick={onPick} />
                ))}
              </div>
              <PickBadge small icon={<ListFilter />} title={tr('search.more-filters')} label={compact ? tr('search.filter') : tr('search.more-filters')} onClick={() => setAll(true)} />
            </div>
          )}
          <InGuide text={text} onDone={onDone} />
          <Results text={text} found={found} ai={ai} onDone={onDone} onWrite={write} />
        </Scrolls>
        <Everywhere text={text} found={found} onDone={onDone} />
      </>
    )
  return (
    <>
      <Scrolls>
        <Choices
          entries={choices}
          after={
            <>
              <RecentFinds max={FEW} onDone={onDone} onWrite={write} />
              <div className="pb-2.5">
                <ChoiceList>
                  <ChoiceLine
                    icon={<ScanSearch />}
                    label={tr('pictureSearch.start')}
                    onClick={() => {
                      chooseFile(doc, filter)
                      onDone()
                    }}
                  />
                </ChoiceList>
              </div>
            </>
          }
        />
      </Scrolls>
      <HelpFoot id="search" />
    </>
  )
}

/** Always at the end of the window, in one line: the open view with only what fits (Enter does the same), or everything that was found, on the page of the search. */
function Everywhere({ text, found: { read }, onDone }: { text: string; found: Found; onDone: () => void }) {
  const { filter, mainView } = useApp(), narrowTo = useNarrow()
  const button = 'flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium transition-colors [&_svg]:size-4.5 [&_svg]:shrink-0 max-sm:[&_svg]:hidden'
  return (
    <div className="flex shrink-0 gap-1.5 border-t border-foreground/10 p-2.5" onMouseDown={(e) => e.preventDefault()}>
      <button
        type="button"
        className={cn(button, 'bg-foreground/20 hover:bg-foreground/28')}
        onClick={() => {
          rememberText(text)
          narrowTo(read.q, read.plain)
          onDone()
        }}
      >
        <Search /> <span className="truncate">{tr('search.search-in', { view: MAIN_VIEWS.find((v) => v.key === mainView)?.title ?? '' })}</span>
      </button>
      <button
        type="button"
        className={cn(button, 'bg-foreground/[0.09] hover:bg-foreground/[0.16]')}
        onClick={() => {
          rememberText(text)
          useUi.getState().go({ view: 'search', filter: { ...filter, tokens: [], query: text } })
          onDone()
        }}
      >
        <Ellipsis /> <span className="truncate">{tr('search.all-results')}</span>
      </button>
    </div>
  )
}

/** People and organisations can't have it. */
const onlyMedia = (doc: Doc, t: Token) => t.k === 'color' || (t.k === 'orgCategory' && !orgCategories(doc).some((c) => c.id === t.id && c.uses.some((u) => u === 'person' || u === 'org')))
/** Of somebody, in this order: first what helps in every view, or what it says of photos. */
const ABOUT = ['thing', 'family', 'links', 'thing:on', 'thing:made'], ABOUT_MEDIA = ['thing', 'thing:on', 'thing:made', 'family', 'links']

/** What is typed, as filters: what it was understood as, then what begins like it, then whoever is meant most likely. */
function useSuggested(text: string, found: Found | null, choices: Entry[], onDone: () => void): (Choice & { sub?: string })[] {
  const { doc, filter, setFilter } = useApp()
  const { narrow } = useFind(onDone), narrowTo = useNarrow(), showsMedia = useShowsMedia()
  if (!text || !found) return []
  const { read, filters } = found, out: (Choice & { sub?: string })[] = []
  if (read.parts.length && read.q)
    out.push({
      key: 'read',
      label: sayQuery(doc, read.q),
      icon: <ListFilter />,
      onPick: () => {
        rememberText(text)
        narrowTo(read.q, read.plain)
        onDone()
      },
    })
  const order = showsMedia ? ABOUT_MEDIA : ABOUT, place = (f: Found['filters'][number]) => ('token' in f ? order.indexOf([f.token.k, f.token.role].filter(Boolean).join(':')) : -1)
  for (const f of [...filters].sort((a, b) => place(a) - place(b)))
    out.push(
      'token' in f
        ? {
            key: tokenKey(f.token),
            icon: <TokenIcon token={f.token} size={20} />,
            label: f.token.k === 'thing' && !f.token.role ? tr('search.only', { token: tokenLabel(doc, f.token) }) : tokenLabel(doc, f.token),
            sub: onlyMedia(doc, f.token) ? tr('search.on-photos') : f.token.role ? ROLES.find((r) => r.role === f.token.role)!.label : undefined,
            onPick: () => {
              if (f.token.k === 'query' || (f.token.k === 'kind' && f.token.id !== LOOSE)) {
                // a kind leads to the view that shows it
                narrowTo(understand(doc, tokenLabel(doc, f.token)).q, '')
                onDone()
              } else if (onlyMedia(doc, f.token) && !showsMedia) {
                remember({ token: f.token })
                useUi.getState().go({ view: 'photos', photoPage: 'all', filter: addToken(filter, f.token) })
                onDone()
              } else narrow(f.token)
            },
          }
        : {
            key: f.category.id,
            icon: <LinkMark c={f.category} />,
            label: f.category.label,
            sub: tr('common.connection'),
            onPick: () => {
              setFilter({ ...filter, query: '', categories: [...new Set([...filter.categories, f.category.id])] })
              onDone()
            },
          },
    )
  // what the open view offers besides, in place of what was typed for it
  const known = new Set(out.map((c) => c.label))
  for (const c of likeTyped(choices, text))
    if (!known.has(c.label))
      out.push({
        ...c,
        onPick: () => {
          c.onPick()
          setFilter({ ...useUi.getState().filter, query: '' })
        },
      })
  return out
}
/** On the page of the search: everything. */
export function AllFinds({ onWrite, children }: { onWrite: () => void; /** while nothing is searched for */ children: ReactNode }) {
  const { filter, setFilter } = useApp()
  const [open, setOpen] = useState<{ group?: Group; text: string }>({ text: '' })
  const whole = open.text === filter.query ? open.group : undefined
  const { text, found, ai } = useFound(whole)
  if (!found) return children
  const write = (query: string) => {
    setFilter({ ...filter, query })
    onWrite()
  }
  return <Results text={text} found={found} ai={ai} whole={whole} onWhole={(group) => setOpen({ group, text: filter.query })} onDone={() => rememberText(text)} onWrite={write} />
}

function Results({ text, found, ai, whole, onWhole, onDone, onWrite }: { text: string; found: Found; ai: Query | null; whole?: Group; /** only on the page: shows all of a group */ onWhole?: (g: Group) => void; onDone: () => void; onWrite: (text: string) => void }) {
  const { doc, filter } = useApp()
  const { narrow, leave } = useFind(onDone), openLinked = useOpenLinked()
  const more = useMemo(() => completions(doc, text), [doc, text])
  // older photos that are not in memory: the photos view has all of them
  const page = !!onWhole, far = !hasAll(), every = useManyPhotos(doc, page && far ? filter : null, false, useDocVersion(doc, { throttleMs: 500 }))
  const count = (g: Group) => (g === 'photos' && far ? every.list.length : found.count[g])
  const { read, photos } = found
  // under the field everything is to be seen at a glance
  const few = <T,>(g: Group, list: T[]) => (page || found.order.length < 3 ? list : list.slice(0, g === found.order[0] ? BEST : OTHERS))
  const people = few('people', found.people), orgs = few('orgs', found.orgs), events = few('events', found.events), days = few('days', found.days), tasks = few('tasks', found.tasks), topics = few('topics', found.topics), facts = few('facts', found.facts), documents = few('documents', found.documents)
  const places = few('places', found.places), areas = few('places', found.areas).slice(0, page ? undefined : Math.max(0, BEST - places.length))
  const toSearch = () => {
    rememberText(text)
    useUi.getState().go({ view: 'search', filter: { ...filter, tokens: [], query: text } })
    onDone()
  }
  const things = (ids: string[]) => ids.map((id) => <ThingRow key={id} id={id} onDone={onDone} />)
  const openFact = (words: string) => {
    useUi.getState().go({ view: 'facts', filter: { ...filter, query: '', tokens: [{ k: 'query', id: printQuery({ word: words, exact: true }) }] } })
    onDone()
  }
  const rows: Record<Group, () => ReactNode> = {
    people: () => things(people),
    orgs: () => things(orgs),
    events: () => things(events.map((e) => e.id)),
    topics: () => things(topics),
    tasks: () => things(tasks),
    places: () => (
      <>
        {things(places.map((p) => p.id))}
        {areas.map((a) => (
          <Row
            key={a.id}
            icon={<PlaceSign size={32} />}
            title={a.name}
            sub={partsText(a.parts).replace(/\s*\n\s*/g, ', ')}
            onClick={() => {
              rememberText(text)
              leave()
              openLinked(a.id)
              onDone()
            }}
            onNarrow={() => narrow({ k: 'query', id: printQuery({ key: 'in', values: [a.name] }) })}
          />
        ))}
      </>
    ),
    days: () =>
      days.map((d) => (
        <Row
          key={d.id}
          icon={<span className={tile}><CalendarDays /></span>}
          title={d.title}
          sub={[d.what, formatPartialDate(parseDateParts(d.start))].filter((x) => x && x !== d.title).join(' · ')}
          onClick={() => {
            leave()
            goDay(d.start)
            onDone()
          }}
        />
      )),
    facts: () => (page ? <div className="divide-y divide-border/70">{facts.map((f) => <FactRow key={f.id} fact={f} />)}</div> : facts.map((f) => <Row key={f.id} pick={f.id} icon={<span className={tile}><MessageSquareText /></span>} title={f.text} onClick={() => openFact(f.text)} />)),
    photos: () => (
      // one row of eight, on the page two; the last one leads to all of them
      <div className={cn('grid gap-1.5 px-2.5 pt-1 pb-1', page ? 'grid-cols-6 md:grid-cols-8' : 'grid-cols-8')}>
        {(whole === 'photos' ? photos : photos.slice(0, page && photos.length > 7 ? 16 : 7)).map((m) => (
          <button
            key={m.id}
            data-pick={filePick(m.id)}
            className="transition hover:scale-105"
            title={m.props.title || m.name}
            onClick={(e) => {
              showPhoto(m.id, { list: photos.map((x) => x.id), from: e.currentTarget.firstElementChild as HTMLElement })
              onDone()
            }}
          >
            <MediaCrop m={m} size={72} className="aspect-square w-full rounded-lg" />
          </button>
        ))}
        {!page && (
          <button className="flex aspect-square w-full items-center justify-center rounded-lg bg-foreground/[0.07] text-foreground transition hover:bg-foreground/[0.12]" title={tr('search.all-in-library')} aria-label={tr('search.all-in-library')} onClick={toSearch}>
            <Ellipsis className="size-5" />
          </button>
        )}
      </div>
    ),
    documents: () =>
      documents.map((m) => (
        <Row
          key={m.id}
          pick={filePick(m.id)}
          icon={<DocThumb m={m} className="size-9 rounded-md" />}
          title={docTitle(m)}
          sub={docSub(m)}
          onClick={() => {
            openDocument(m, wordsIn(read.q))
            onDone()
          }}
        />
      )),
  }
  const shown: Record<Group, number> = { people: people.length, orgs: orgs.length, events: events.length, topics: topics.length, tasks: tasks.length, places: places.length + areas.length, days: days.length, facts: facts.length, photos: Math.min(photos.length, 16), documents: documents.length }
  // the help: under the field only what is about just that, on the page also where it is only mentioned
  const help = useMemo(() => findHelp(text).filter((x) => x.score >= (page ? 0.3 : 0.6)).slice(0, page ? 6 : 3), [text, page]), helpFirst = !!help.length && help[0].score > Math.max(0.85, found.best)
  const nothing = !found.order.length && !help.length
  const helpRows = help.length > 0 && (
    <Section title={tr('help.title')}>
      {help.map((x) => (
        <HelpRow
          key={x.help.id}
          help={x.help}
          onOpen={() => {
            rememberText(text)
            onDone()
          }}
        />
      ))}
    </Section>
  )
  return (
    <>
      {(more.length > 0 || ai || (page && read.parts.length > 0)) && (
        <div className="px-1.5 pt-1.5">
          {page && read.parts.length > 0 && read.q && <p className="px-2.5 pb-1 text-sm text-muted-foreground">{sayQuery(doc, read.q)}</p>}
          {ai && <Row icon={<span className={tile}><QuestionMark /></span>} title={tr('search.ai-reads', { x: sayQuery(doc, ai) })} onClick={() => onWrite(sayQuery(doc, ai))} />}
          {more.map((x) => <Row key={x} icon={<span className={tile}><Search /></span>} title={x} onClick={() => onWrite(`${x} `)} />)}
        </div>
      )}
      {helpFirst && helpRows}
      {found.order.map((g) => (
        <Section key={g} title={TITLES[g]} action={page && whole !== g && count(g) > shown[g] ? <button className={actionClass} onClick={() => (g === 'photos' && far ? useUi.getState().go({ view: 'photos', photoPage: 'all' }) : onWhole(g))}>{tr('search.show-group', { n: count(g) })}</button> : undefined}>
          {rows[g]()}
        </Section>
      ))}
      {!helpFirst && helpRows}
      {nothing && <p className="px-4 pt-3 pb-5 text-center text-sm text-muted-foreground">{tr('common.no-results')}</p>}
    </>
  )
}
