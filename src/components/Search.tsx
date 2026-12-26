import { number, tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ArrowLeft, CalendarDays, ChevronDown, CircleX, Contact, Ellipsis, History, Images, Link, Lightbulb, ListFilter, MapPin, MessageSquareText, Search, Users, X } from '@/components/icons'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { eventOf, eventPlace, whenText } from '@/model/events'
import { addToken, dropToken, EMPTY_FILTER, filterActive, LOOSE, sameToken, tokenLabel, VIEW_FILTERS, type MediaRole, type Sort, type Token, type ViewFilter } from '@/model/filter'
import { useMediaVersion } from '@/model/mediaStore'
import { categoryOf, displayName, getThing, isDeleted, kindOf, liveCategories, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { labelCounts } from '@/model/mediaLabels'
import { isDocument } from '@/model/media'
import { library } from '@/model/mediaStore'
import { orgCategories, orgsByCategory, partsText, peopleByCategory, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { searchAll } from '@/model/search'
import { selectionOf, useUi, type Recent } from '@/state/ui'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Dot } from './Categories'
import { floatSurface, MAIN_VIEWS } from './MainViewSwitch'
import { MediaCrop } from './photo/MediaView'
import { docTitle } from '@/model/documents'
import { openDocument } from './doc/Documents'
import { docSub, DocThumb } from './doc/DocThumb'
import { showPhoto } from './photo/open'
import { thingSub } from './photo/things'
import { SelectionEmoji } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'

/*
 * One search and one filter for every view; on desktop the list next to it has its own (`side`).
 * What was chosen stands as chips in the field and stays when the view changes; the button next to it opens the filter, which also holds what the
 * open view can show or hide (FilterOptions).
 */

const RECENT_KEEP = 8

/** The name of what lies under the search. */
export function useViewName() {
  const { mainView } = useApp()
  return MAIN_VIEWS.find((v) => v.key === mainView)?.title ?? ''
}

/** What can be narrowed down in the view this filter belongs to. */
function useViewFilters(): ViewFilter[] {
  const { side, mainView } = useApp()
  return VIEW_FILTERS[side === 'list' ? 'list' : mainView]
}

/** Whether there are photos or files in the view this search belongs to. */
function useShowsMedia() {
  const { side, mainView } = useApp()
  return side !== 'list' && ['photos', 'documents', 'map'].includes(mainView)
}

function remember(r: Recent) {
  const { recent, set } = useUi.getState()
  const key = JSON.stringify(r)
  set({ recent: [r, ...recent.filter((x) => JSON.stringify(x) !== key)].slice(0, RECENT_KEEP) })
}

/** Opens a find, or narrows everything down to it. */
function useFind(onDone: () => void) {
  const { doc, select, filter, setFilter, compact } = useApp()
  const showsMedia = useShowsMedia()
  const narrow = (token: Token) => {
    remember({ token })
    // who made something is only known of photos and files
    if (token.role && !showsMedia) useUi.getState().go({ view: 'photos', photoPage: 'all', filter: addToken(filter, token) })
    else setFilter(addToken(filter, token))
    onDone()
  }
  const open = (id: string) => {
    const kind = kindOf(getThing(doc, id))
    remember({ open: id })
    setFilter({ ...filter, query: '' })
    // phone: the photo that was open would lie over it
    if (compact && useUi.getState().openPhoto) useUi.getState().goBack()
    select(selectionOf(kind, id))
    onDone()
  }
  return { narrow, open }
}

// ---------------------------------------------------------------- finds

const tile = 'flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground/5 text-muted-foreground [&_svg]:size-4.5'

function TokenIcon({ token, size = 36 }: { token: Token; size?: number }) {
  const { doc } = useApp()
  const t = getThing(doc, token.id), kind = kindOf(t)
  const icon = (el: ReactNode) => (
    <span className={tile} style={{ width: size, height: size }}>
      {el}
    </span>
  )
  if (token.k === 'text') return icon(<Search />)
  if (token.k === 'color') return <span className="shrink-0 rounded-full ring-1 ring-foreground/15 ring-inset" style={{ width: size, height: size, background: token.id }} />
  if (token.k === 'kind' && token.id === LOOSE) return icon(<Images />)
  if (token.k === 'kind') return icon(token.id === KIND.org ? <Contact /> : <Users />)
  if (token.k === 'area') return icon(<MapPin />)
  if (token.k === 'family') return icon(<Users />)
  if (token.k === 'links') return icon(<Link />)
  if (token.k === 'orgCategory' || kind === KIND.place) return <span className="flex shrink-0 justify-center" style={{ width: size }}><SelectionEmoji id={token.id} /></span>
  if (kind === KIND.event) return icon(<CalendarDays />)
  if (kind === KIND.topic) return icon(<Lightbulb />)
  return <ThingAvatar thing={t} size={size} />
}

/** One line of the finds. `onNarrow`: a button at its end makes a filter of it. */
function Row({ icon, title, sub, active, onClick, onNarrow }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; active?: boolean; onClick: () => void; onNarrow?: () => void }) {
  return (
    <div className={cn('group/find flex items-center rounded-xl', active ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]')} data-find>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-1.5 pb-2">
      <h3 className="px-2.5 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

function ThingRow({ id, active, onDone }: { id: string; active?: boolean; onDone: () => void }) {
  const { doc } = useApp()
  const { open, narrow } = useFind(onDone)
  const t = getThing(doc, id), kind = kindOf(t)
  if (!t || isDeleted(t)) return null
  const event = kind === KIND.event ? eventOf(id, t) : undefined
  const sub = event ? [whenText(event), eventPlace(t)].filter(Boolean).join(' · ') : kind === KIND.place ? partsText(placeInfo(doc, id, t).parts).replace(/\s*\n\s*/g, ', ') : kind === KIND.topic ? thingSub(doc, id) : kind === KIND.org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t)
  return <Row active={active} icon={<TokenIcon token={{ k: 'thing', id }} />} title={kind === KIND.place ? placeTitle(placeInfo(doc, id, t)) : displayName(t)} sub={sub} onClick={() => open(id)} onNarrow={() => narrow({ k: 'thing', id })} />
}

const tokenKey = (t: Token) => [t.k, t.id, t.role].join()
const ROLES: { role?: MediaRole; label: string }[] = [{ label: tr('search.seen-or-made') }, { role: 'on', label: tr('search.only-seen') }, { role: 'made', label: tr('search.only-made') }]

function Finds({ onDone }: { onDone: () => void }) {
  const { doc, filter, setFilter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const view = useViewName(), fits = useViewFilters()
  const { narrow } = useFind(onDone), showsMedia = useShowsMedia()
  const recent = useUi((u) => u.recent)
  const q = filter.query.trim()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => (q ? searchAll(doc, q) : null), [doc, q, version, media])
  if (!found) {
    const kinds = ([{ k: 'kind', id: KIND.person }, { k: 'kind', id: KIND.org }] as Token[]).filter((t) => fits.includes(t.id as ViewFilter))
    const known = recent.filter((r) => ('open' in r ? !isDeleted(getThing(doc, r.open)) : ['text', 'kind', 'color'].includes(r.token.k) || !isDeleted(getThing(doc, r.token.id))))
    return (
      <>
        {known.length > 0 && (
          <Section title={tr('search.recent')}>
            {known.map((r) => ('open' in r ? <ThingRow key={r.open} id={r.open} onDone={onDone} /> : <Row key={tokenKey(r.token)} icon={r.token.k === 'text' ? <span className={tile}><History /></span> : <TokenIcon token={r.token} />} title={tokenLabel(doc, r.token)} onClick={() => narrow(r.token)} />))}
          </Section>
        )}
        {kinds.length > 0 && (
          <Section title={tr('search.filter')}>
            {kinds.map((t) => (
              <Row key={t.id} icon={<TokenIcon token={t} />} title={tokenLabel(doc, t)} onClick={() => narrow(t)} />
            ))}
          </Section>
        )}
      </>
    )
  }
  const { filters, people, orgs, places, events, topics, facts, photos, documents } = found
  /** People and organisations can't have it. */
  const onlyMedia = (t: Token) => t.k === 'color' || (t.k === 'orgCategory' && !orgCategories(doc).some((c) => c.id === t.id && c.uses.some((u) => u === 'person' || u === 'org')))
  const photosWith = (token: Token) => {
    remember({ token })
    useUi.getState().go({ view: 'photos', photoPage: 'all', filter: addToken(filter, token) })
    onDone()
  }
  return (
    <>
      <div className="px-1.5 pt-1.5">
        <Row icon={<span className={cn(tile, 'bg-primary text-primary-foreground')}><Search /></span>} title={<>{tr('search.search-in', { view })}</>} sub={`„${q}“`} active onClick={() => narrow({ k: 'text', id: q })} />
      </div>
      {filters.length > 0 && (
        <Section title={tr('search.filter')}>
          {filters.map((f) =>
            'token' in f ? (
              <Row key={tokenKey(f.token)} icon={<TokenIcon token={f.token} />} title={f.token.k === 'thing' && !f.token.role ? tr('search.only', { token: tokenLabel(doc, f.token) }) : tokenLabel(doc, f.token)} sub={onlyMedia(f.token) ? tr('search.on-photos') : f.token.role ? ROLES.find((r) => r.role === f.token.role)!.label : undefined} onClick={() => (onlyMedia(f.token) && !showsMedia ? photosWith(f.token) : narrow(f.token))} />
            ) : (
              <Row
                key={f.category.id}
                icon={<span className={tile}><Dot color={f.category.color} /></span>}
                title={f.category.label}
                sub={tr('common.connection')}
                onClick={() => {
                  setFilter({ ...filter, query: '', categories: [...new Set([...filter.categories, f.category.id])] })
                  onDone()
                }}
              />
            ),
          )}
        </Section>
      )}
      {[
        [tr('common.persons'), people],
        [tr('common.orgs'), orgs],
        [tr('common.places'), places.map((p) => p.id)],
        [tr('common.events'), events.map((e) => e.id)],
        [tr('common.things'), topics],
      ].map(([title, list]) =>
        list.length ? (
          <Section key={title as string} title={title as string}>
            {(list as string[]).map((id) => (
              <ThingRow key={id} id={id} onDone={onDone} />
            ))}
          </Section>
        ) : null,
      )}
      {facts.length > 0 && (
        <Section title={tr('common.facts')}>
          {facts.map((f) => (
            <Row
              key={f.id}
              icon={<span className={tile}><MessageSquareText /></span>}
              title={f.text}
              onClick={() => {
                useUi.getState().go({ view: 'facts', filter: addToken(filter, { k: 'text', id: q }) })
                onDone()
              }}
            />
          ))}
        </Section>
      )}
      {photos.length > 0 && (
        <Section title={tr('common.photos')}>
          {/* one or two rows of eight; the last one leads to all of them */}
          <div className="grid grid-cols-8 gap-1.5 px-2.5 pt-1 pb-1">
            {photos.slice(0, photos.length > 7 ? 15 : 7).map((m) => (
              <button
                key={m.id}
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
            <button
              className="flex aspect-square w-full items-center justify-center rounded-lg bg-foreground/[0.07] text-foreground transition hover:bg-foreground/[0.12]"
              title={tr('search.all-in-library')}
              aria-label={tr('search.all-in-library')}
              onClick={() => photosWith({ k: 'text', id: q })}
            >
              <Ellipsis className="size-5" />
            </button>
          </div>
        </Section>
      )}
      {documents.length > 0 && (
        <Section title={tr('common.documents')}>
          {documents.map((m) => (
            <Row
              key={m.id}
              icon={<DocThumb m={m} className="size-9 rounded-md" />}
              title={docTitle(m)}
              sub={docSub(m)}
              onClick={() => {
                openDocument(m, q)
                onDone()
              }}
            />
          ))}
        </Section>
      )}
      {![filters, people, orgs, places, events, topics, facts, photos, documents].some((x) => x.length) && <p className="px-4 pt-3 pb-5 text-center text-sm text-muted-foreground">{tr('common.no-results')}</p>}
    </>
  )
}

// ---------------------------------------------------------------- the field

/** Of whoever is searched for: what they are on, what they made, or both. */
function RoleMenu({ token, children }: { token: Token; children: ReactNode }) {
  const { filter, setFilter } = useApp()
  const choose = ({ role: _, ...t }: Token, role?: MediaRole) => (role ? { ...t, role } : t)
  // the field around it would open or take the press
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <span className="contents" onClick={stop}>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex h-full min-w-0 items-center gap-1.5" title={tr('search.seen-or-made')}>
          {children}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <MenuRadioGroup value={token.role ?? ''} onValueChange={(v: string) => setFilter({ ...filter, tokens: filter.tokens.map((t) => (sameToken(t, token) ? choose(t, (v || undefined) as MediaRole | undefined) : t)) })}>
            {ROLES.map(({ role, label }) => (
              <MenuRadioItem key={label} value={role ?? ''} closeOnClick>
                {label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

/** What everything is narrowed down to; a tap on the cross takes it away. */
function Chips({ className, fixed }: { className?: string; /** they can only be taken away */ fixed?: boolean }) {
  const { doc, filter, setFilter, view, setView } = useApp()
  const media = useShowsMedia()
  const chip = (key: string, icon: ReactNode, label: string, onRemove: () => void, refine?: Token) => (
    <span key={key} className="flex h-8 max-w-56 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.08] pr-1 pl-1.5 text-sm font-medium">
      {refine ? (
        <RoleMenu token={refine}>
          {icon}
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </RoleMenu>
      ) : (
        <>
          {icon}
          <span className="truncate">{label}</span>
        </>
      )}
      <button
        className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
        title={tr('common.remove-named', { name: label })}
        aria-label={tr('common.remove-named', { name: label })}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onRemove()
        }}
      >
        <X className="size-3.5" />
      </button>
    </span>
  )
  const all = [
    ...(view === 'trash' ? [chip('trash', null, tr('search.trash'), () => setView('all'))] : []),
    ...(filter.coreOnly ? [chip('core', null, tr('search.core'), () => setFilter({ ...filter, coreOnly: false }))] : []),
    ...filter.categories.map((id) => {
      const c = categoryOf(doc, id)
      return chip(id, <Dot color={c.color} className="ml-1 size-2.5" />, c.label, () => setFilter({ ...filter, categories: filter.categories.filter((x) => x !== id) }))
    }),
    ...filter.tokens.map((t) => {
      const refine = media && !fixed && t.k === 'thing' && t.as === undefined && ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, t.id)))
      return chip(tokenKey(t), t.k === 'text' || t.k === 'kind' ? null : <TokenIcon token={t} size={22} />, tokenLabel(doc, media ? t : { ...t, role: undefined }), () => setFilter(dropToken(filter, t)), refine ? t : undefined)
    }),
  ]
  if (!all.length) return null
  return <span className={cn('flex min-w-0 items-center gap-1 overflow-x-auto rounded-full [scrollbar-width:none]', className)}>{all}</span>
}

const narrowed = (f: ReturnType<typeof useApp>['filter'], view: string) => filterActive(f) || view === 'trash'

/** Its label names it (`id`): else a press beside the field would press the first button in it. */
function Input({ id, onEnter, autoFocus, onFocus, inputRef }: { id: string; onEnter?: () => void; autoFocus?: boolean; onFocus?: () => void; inputRef?: React.Ref<HTMLInputElement> }) {
  const { filter, setFilter, view } = useApp()
  const clearAll = useClearAll()
  const last = filter.tokens.at(-1)
  return (
    <>
      <input
        id={id}
        ref={inputRef}
        autoFocus={autoFocus}
        className={cn('h-full flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground', last ? 'min-w-6' : 'min-w-16')}
        placeholder={narrowed(filter, view) ? '' : tr('common.search')}
        aria-label={tr('common.search')}
        enterKeyHint="search"
        autoComplete="off"
        value={filter.query}
        onFocus={onFocus}
        onChange={(e) => setFilter({ ...filter, query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter?.()
          if (e.key === 'Backspace' && !filter.query && last) setFilter(dropToken(filter, last))
        }}
      />
      {(filter.query || narrowed(filter, view)) && (
        <IconButton title={tr('common.clear-search')} onClick={clearAll}>
          <CircleX filled className="size-[18px] text-muted-foreground/40" />
        </IconButton>
      )}
    </>
  )
}
function useClearAll() {
  const { filter, setFilter, setView, mainView } = useApp()
  return () => {
    setFilter({ ...EMPTY_FILTER, sort: filter.sort, showOrgs: filter.showOrgs })
    setView('all')
    if (mainView === 'documents') useUi.getState().set({ docsHidden: [] })
  }
}
/** What is typed becomes a filter. */
function useCommitText() {
  const { filter, setFilter } = useApp()
  return () => {
    const id = filter.query.trim()
    if (!id) return
    remember({ token: { k: 'text', id } })
    setFilter(addToken(filter, { k: 'text', id }))
  }
}

/** Desktop: the search in the top bar. The finds hang under it while it is used; the view behind is already filtered. */
export function SearchField() {
  const field = useId()
  const { filter } = useApp()
  const commitText = useCommitText()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  const [marked, setMarked] = useState(-1)
  const close = () => {
    setOpen(false)
    setMarked(-1)
    input.current?.blur()
  }
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  // ⌘F and ⌘K, like in any app
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || !['f', 'k'].includes(e.key.toLowerCase())) return
      if (document.querySelector('[data-slot=dialog-overlay]')) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const rows = () => [...(box.current?.querySelectorAll<HTMLElement>('[data-find] > button:first-child') ?? [])]
  const move = (by: number) => {
    const all = rows()
    if (!all.length) return
    const next = Math.min(all.length - 1, Math.max(-1, marked + by))
    setMarked(next)
    all.forEach((el, i) => el.parentElement!.toggleAttribute('data-marked', i === next))
    all[next]?.scrollIntoView({ block: 'nearest' })
  }
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    setMarked(-1)
    rows().forEach((el) => el.parentElement!.removeAttribute('data-marked'))
  }, [filter.query])
  return (
    <div
      ref={box}
      className="relative flex max-w-120 min-w-0 flex-[8] items-center gap-2 @max-3xs/bar:hidden"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          move(e.key === 'ArrowDown' ? 1 : -1)
        }
      }}
    >
      <label htmlFor={field} className={cn('flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full pr-2 pl-4', floatSurface)}>
        <Search className="size-5 shrink-0 text-muted-foreground" />
        <Chips className="max-w-[70%]" />
        <Input
          id={field}
          inputRef={input}
          onFocus={() => setOpen(true)}
          onEnter={() => {
            if (marked >= 0) return rows()[marked]?.click()
            commitText()
            close()
          }}
        />
      </label>
      <FilterMenu className={cn('size-12', floatSurface)} />
      {open && (
        <div className="absolute top-14 left-0 z-50 max-h-[min(36rem,calc(100dvh-6rem))] w-[max(100%,28rem)] max-w-[calc(100vw-2rem)] animate-in overflow-y-auto overscroll-contain rounded-3xl bg-popover text-popover-foreground shadow-xl ring-1 ring-foreground/10 duration-150 fade-in-0 slide-in-from-top-1 [&_[data-marked]]:bg-foreground/[0.07]">
          <Finds onDone={close} />
        </div>
      )}
    </div>
  )
}

/** Desktop, at the bottom of the list: narrows down only the list, right while typing. */
export function ListSearch() {
  const field = useId()
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex items-center gap-2 [&>*]:pointer-events-auto">
      <label htmlFor={field} className={cn('flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full pr-1.5 pl-3.5', floatSurface)}>
        <Search className="size-4.5 shrink-0 text-muted-foreground" />
        <Chips className="max-w-[65%]" />
        <Input id={field} />
      </label>
      <FilterMenu className={cn('size-11', floatSurface)} />
    </div>
  )
}

/** Phone, at the bottom of every view: a tap opens the search screen. `children` stand left of it. */
export function SearchPill({ children }: { children?: ReactNode }) {
  const { filter, view } = useApp()
  return (
    <div className="flex w-full items-center gap-2">
      {children}
      <div className={cn('flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full pr-2 pl-4 text-base text-muted-foreground', floatSurface)} role="button" tabIndex={0} aria-label={tr('common.search')} onClick={() => useUi.getState().set({ searching: true })}>
        <Search className="size-5 shrink-0" />
        {narrowed(filter, view) ? <Chips /> : filter.query ? <span className="truncate text-foreground">{filter.query}</span> : tr('common.search')}
      </div>
      <FilterMenu className={cn('size-12', floatSurface)} />
    </div>
  )
}

/** Phone: the search covers the screen; back leads to where one was. */
export function SearchScreen() {
  const field = useId()
  const searching = useUi((u) => u.searching)
  const { filter, setFilter } = useApp()
  const commitText = useCommitText()
  if (!searching) return null
  const close = () => useUi.getState().set({ searching: false })
  return (
    <div className="fixed inset-0 z-70 flex animate-in flex-col bg-muted pt-[calc(var(--safe-t)+0.5rem)] pr-(--safe-r) pl-(--safe-l) duration-200 fade-in-0 slide-in-from-bottom-4" role="dialog" aria-label={tr('common.search')}>
      <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
        <button
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-background shadow-xs"
          title={tr('common.back')}
          aria-label={tr('common.back')}
          onClick={() => {
            setFilter({ ...filter, query: '' })
            close()
          }}
        >
          <ArrowLeft className="size-5" />
        </button>
        <label htmlFor={field} className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-background pr-1.5 pl-4 shadow-xs">
          <Chips fixed className="max-w-[65%]" />
          <Input
            id={field}
            autoFocus
            onEnter={() => {
              commitText()
              close()
            }}
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-[calc(var(--safe-b)+1rem)]">
        <Finds onDone={close} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- the filter

const useSlot = create<{ el: HTMLElement | null; /** the side whose filter is open */ open: string }>(() => ({ el: null, open: '' }))
/** For an option that leads somewhere else. */
export const closeFilter = () => useSlot.setState({ open: '' })
const setSlot = (el: HTMLElement | null) => useSlot.setState({ el })

/** What the open view can show, hide and order: stands on top of the filter menu. */
export function FilterOptions({ children }: { children: ReactNode }) {
  const el = useSlot((s) => s.el)
  if (!el) return null
  // a view takes every press on it as one on the drawing
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return createPortal(
    <div className="contents" onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onContextMenu={stop} onTouchStart={stop} onClick={stop} onWheel={stop}>
      {children}
    </div>,
    el,
  )
}
/** A card of rows in the filter menu. */
export function FilterGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h3 className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>}
      <div className="divide-y divide-border/70 overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:bg-white/[0.06] dark:ring-white/10">{children}</div>
    </section>
  )
}

/** The name of a switch with what it means below. */
export function OptionText({ title, hint }: { title: string; hint: string }) {
  return (
    <>
      <span className="block">{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </>
  )
}

const SORTS: { value: Sort; label: string }[] = [
  { value: 'relevant', label: tr('search.relevant') },
  { value: 'name', label: tr('common.first-name') },
  { value: 'familyName', label: tr('common.last-name') },
  { value: 'updated', label: tr('search.last-changed') },
  { value: 'created', label: tr('search.last-added') },
]

/** Every label something in this view has, to tap: the ones chosen narrow it down. */
function LabelChoice() {
  const { doc, filter, setFilter, side, mainView } = useApp()
  useMediaVersion()
  const view = side === 'list' ? 'list' : mainView
  const media = view === 'photos' || view === 'map' ? library().live.filter((m) => !isDocument(m)) : view === 'documents' ? library().live : []
  const counts = labelCounts(doc, media)
  // the map has its organisations by label already (MapOptions)
  if (['list', 'contacts', 'graph'].includes(view)) for (const by of [orgsByCategory(doc), peopleByCategory(doc)]) for (const [id, all] of by) counts.set(id, (counts.get(id) ?? 0) + all.length)
  const chosen = (id: string) => filter.tokens.some((t) => t.k === 'orgCategory' && t.id === id)
  const labels = orgCategories(doc).filter((c) => counts.has(c.id) || chosen(c.id))
  if (!labels.length) return null
  return (
    <section>
      <h3 className="px-3 pb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('common.labels')}</h3>
      <div className="flex flex-wrap gap-1.5">
        {labels.map((c) => {
          const on = chosen(c.id), token: Token = { k: 'orgCategory', id: c.id }
          return (
            <button key={c.id} aria-pressed={on} className={cn('flex h-8 max-w-full items-center gap-1.5 rounded-full px-2.5 text-sm transition', on ? 'bg-primary text-primary-foreground' : 'bg-background shadow-xs hover:brightness-95 dark:bg-white/[0.08]')} onClick={() => setFilter(on ? dropToken(filter, token) : { ...addToken(filter, token), query: filter.query })}>
              <span className="leading-none">{c.emoji}</span>
              <span className="truncate">{c.label}</span>
              <span className={cn('text-xs tabular-nums', on ? 'opacity-70' : 'text-muted-foreground')}>{number(counts.get(c.id) ?? 0)}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** The same button in every view; its menu has what the view can be narrowed down by, the rest is greyed out under „Mehr“. */
export function FilterMenu({ className }: { className?: string }) {
  const { doc, filter, setFilter, view, setView, side, compact, mainView } = useApp()
  const clearAll = useClearAll()
  const fits = useViewFilters()
  const kind = (id: string) => ({ k: 'kind', id }) as Token
  const has = (t: Token) => filter.tokens.some((x) => sameToken(x, t))
  const fewer = useUi((u) => u.docsHidden.length > 0) && side === 'main' && mainView === 'documents'
  const on = narrowed(filter, view) || fewer
  const toggle = (t: Token) => (v: boolean) => setFilter(v ? { ...addToken(filter, t), query: filter.query } : dropToken(filter, t))
  const switches: { fit: ViewFilter; key: string; label: string; icon?: ReactNode; checked: boolean; onChange: (v: boolean) => void }[] = [
    { fit: 'person', key: 'person', label: tr('search.only-persons'), checked: has(kind(KIND.person)), onChange: toggle(kind(KIND.person)) },
    { fit: 'org', key: 'org', label: tr('search.only-orgs'), checked: has(kind(KIND.org)), onChange: toggle(kind(KIND.org)) },
    { fit: 'core', key: 'core', label: tr('search.only-core'), checked: filter.coreOnly, onChange: (coreOnly) => setFilter({ ...filter, coreOnly }) },
    { fit: 'trash', key: 'trash', label: tr('search.trash'), checked: view === 'trash', onChange: (v) => setView(v ? 'trash' : 'all') },
    ...liveCategories(doc).map((c) => ({
      fit: 'links' as const,
      key: c.id,
      label: c.label,
      icon: <Dot color={c.color} />,
      checked: filter.categories.includes(c.id),
      onChange: (v: boolean) => setFilter({ ...filter, categories: v ? [...filter.categories, c.id] : filter.categories.filter((x) => x !== c.id) }),
    })),
  ]
  // what was switched on in another view still holds here: it can be switched off here too
  const usable = switches.filter((x) => fits.includes(x.fit) || x.checked), rest = switches.filter((x) => !usable.includes(x))
  const rows = (list: typeof switches, disabled?: boolean) => list.map((x) => <SwitchRow key={x.key} label={x.label} icon={x.icon} checked={x.checked} onChange={x.onChange} disabled={disabled} />)
  const plain = usable.filter((x) => x.fit !== 'links'), links = usable.filter((x) => x.fit === 'links')
  const open = useSlot((s) => s.open === side)
  return (
    <Popover open={open} onOpenChange={(o) => useSlot.setState({ open: o ? side : '' })}>
      <PopoverTrigger className={cn('flex shrink-0 items-center justify-center rounded-full transition-colors hover:bg-sidebar-accent', className, on && 'bg-primary text-primary-foreground hover:bg-primary/85')} title={tr('search.filter')} aria-label={on ? tr('search.filter-active') : tr('search.filter')}>
        <ListFilter className="size-5" />
      </PopoverTrigger>
      <PopoverContent align={side === 'list' ? 'start' : 'end'} side={compact || side === 'list' ? 'top' : 'bottom'} className="block max-h-[min(80dvh,var(--available-height))] w-88 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-3xl bg-muted p-3">
        <div className="mb-3 flex items-center justify-between px-3">
          <span className="text-base font-semibold">{tr('search.filter')}</span>
          {on && (
            <button className="text-sm font-medium text-[#0a84ff]" onClick={clearAll}>
              {tr('common.reset')}
            </button>
          )}
        </div>
        <div className="grid gap-4">
          {side === 'main' && <div ref={setSlot} className="grid gap-4 empty:hidden" />}
          <LabelChoice />
          {(plain.length > 0 || fits.includes('sort')) && (
            <FilterGroup>
              {rows(plain)}
              {fits.includes('sort') && <ChoiceRow label={tr('search.list-by')} value={filter.sort} options={SORTS} onChange={(sort) => setFilter({ ...filter, sort })} />}
            </FilterGroup>
          )}
          {links.length > 0 && <FilterGroup title={tr('common.connections')}>{rows(links)}</FilterGroup>}
          {rest.length > 0 && (
            <details className="group/more">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 px-3 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                {tr('common.more')} <ChevronDown className="size-4 transition-transform group-open/more:rotate-180" />
              </summary>
              <div className="pt-1">
                <FilterGroup>{rows(rest, true)}</FilterGroup>
              </div>
            </details>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

