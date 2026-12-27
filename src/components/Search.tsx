import { number, tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ArrowLeft, ChevronDown, CircleX, ListFilter, Search, X } from '@/components/icons'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { addToken, dropToken, EMPTY_FILTER, filterActive, sameToken, tokenLabel, type MediaRole, type Sort, type Token, type ViewFilter } from '@/model/filter'
import { useMediaVersion } from '@/model/mediaStore'
import { categoryOf, getThing, kindOf, liveCategories } from '@/model/ops'
import { labelCounts } from '@/model/mediaLabels'
import { isDocument } from '@/model/media'
import { library } from '@/model/mediaStore'
import { orgCategories, orgsByCategory, peopleByCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { describe } from '@/model/searchSays'
import { useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Dot } from './Categories'
import { Finds, ROLES, TokenIcon, tokenKey, useCommit, useShowsMedia, useViewFilters } from './Finds'
import { floatSurface } from './MainViewSwitch'

/*
 * One search and one filter for every view; on desktop the list next to it has its own (`side`).
 * What was chosen stands as chips in the field and stays when the view changes; the button next to it opens the filter, which also holds what the
 * open view can show or hide (FilterOptions).
 */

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
  const chip = (key: string, icon: ReactNode, label: string, onRemove: () => void, refine?: Token, /** back into the field, to change it */ onWrite?: () => void) => (
    <span key={key} className="flex h-8 max-w-56 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.08] pr-1 pl-1.5 text-sm font-medium">
      {refine ? (
        <RoleMenu token={refine}>
          {icon}
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </RoleMenu>
      ) : onWrite ? (
        <button className="h-full min-w-0 truncate" title={tr('common.edit')} onClick={onWrite}>
          {label}
        </button>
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
      const words = t.k === 'text' ? t.id : t.k === 'query' ? describe(doc, t.id) : ''
      return chip(tokenKey(t), words || t.k === 'kind' ? null : <TokenIcon token={t} size={22} />, tokenLabel(doc, media ? t : { ...t, role: undefined }), () => setFilter(dropToken(filter, t)), refine ? t : undefined, words ? () => setFilter({ ...dropToken(filter, t), query: [words, filter.query].filter(Boolean).join(' ') }) : undefined)
    }),
  ]
  if (!all.length) return null
  return <span className={cn('flex min-w-0 items-center gap-1 overflow-x-auto rounded-full [scrollbar-width:none]', className)}>{all}</span>
}

const narrowed = (f: ReturnType<typeof useApp>['filter'], view: string) => filterActive(f) || view === 'trash'

/** Its label names it (`id`): else a press beside the field would press the first button in it. */
function Input({ id, onEnter, autoFocus, onFocus, inputRef }: { id: string; onEnter?: () => void; autoFocus?: boolean; onFocus?: () => void; inputRef?: React.Ref<HTMLInputElement> }) {
  const { filter, setFilter, view, mainView, side } = useApp()
  const clearAll = useClearAll()
  const last = filter.tokens.at(-1)
  return (
    <>
      <input
        id={id}
        data-search-field={side === 'main' ? '' : undefined}
        ref={inputRef}
        autoFocus={autoFocus}
        className={cn('h-full flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground', last ? 'min-w-6' : 'min-w-16')}
        placeholder={narrowed(filter, view) ? '' : tr('common.search')}
        aria-label={tr('common.search')}
        enterKeyHint="search"
        autoComplete="off"
        value={filter.query}
        onFocus={onFocus}
        onChange={(e) => {
          // the finds stand under what was opened from them
          if (side === 'main' && mainView === 'search' && useUi.getState().page) useUi.getState().go({ view: 'search' })
          setFilter({ ...filter, query: e.target.value })
        }}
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

/** Desktop: the search in the top bar. The finds hang under it while it is used; the view behind is already filtered. */
export function SearchField() {
  const field = useId()
  const { filter, mainView } = useApp()
  const page = useUi((u) => u.page), onPage = mainView === 'search' && !page
  const commitText = useCommit()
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
  const rows = () => [...((onPage ? document.querySelector('[data-finds]') : box.current)?.querySelectorAll<HTMLElement>('[data-find] > button:first-child') ?? [])]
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
      {open && !onPage && (
        <div className="absolute top-14 left-0 z-50 max-h-[min(36rem,calc(100dvh-6rem))] w-[max(100%,28rem)] max-w-[calc(100vw-2rem)] animate-in overflow-y-auto overscroll-contain rounded-3xl bg-popover text-popover-foreground shadow-xl ring-1 ring-foreground/10 duration-150 fade-in-0 slide-in-from-top-1 [&_[data-marked]]:bg-foreground/[0.07]">
          <Finds onDone={close} onWrite={() => input.current?.focus()} />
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
  const { filter, setFilter, mainView } = useApp()
  const commitText = useCommit()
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
            if (mainView !== 'search') setFilter({ ...filter, query: '' })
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
        <Finds onDone={close} onWrite={() => document.getElementById(field)?.focus()} />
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

