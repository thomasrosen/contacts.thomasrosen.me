import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { GlassPane, glassMenu } from '@/components/glass/Glass'
import { number, tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ChevronDown, CircleX, ListFilter, Loader, Search, X } from '@/components/icons'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useOverKeyboard, useSwipeDown } from '@/hooks/useSearchPlace'
import { cn } from '@/lib/utils'
import { addToken, dropToken, EMPTY_FILTER, filterActive, sameToken, tokenLabel, type MediaRole, type Sort, type Token, type ViewFilter } from '@/model/filter'
import { useLabelCounts } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { categoryOf, getThing, kindOf, liveCategories } from '@/model/ops'
import { isDocument } from '@/model/media'
import { library } from '@/model/mediaStore'
import { orgCategories, orgsByCategory, peopleByCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { describe } from '@/model/searchSays'
import { useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Dot } from './Categories'
import { Finds, ROLES, TokenIcon, tokenKey, useCommit, useShowsMedia, useViewFilters } from './Finds'
import { usePictureDrop, useReading } from './photo/pictureSearch'
import { WrapInput } from './WrapInput'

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

/** Of the picture that is searched with: everything similar, or only its stack. */
function LikeMenu({ token, children }: { token: Token; children: ReactNode }) {
  const { filter, setFilter } = useApp()
  return (
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex h-full min-w-0 items-center gap-1.5" title={tr('pictureSearch.which')}>
          {children}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <MenuRadioGroup value={token.k} onValueChange={(k: 'like' | 'stack') => setFilter({ ...filter, tokens: filter.tokens.map((t) => (sameToken(t, token) ? { ...t, k } : t)) })}>
            <MenuRadioItem value="like" closeOnClick>{tr('pictureSearch.all')}</MenuRadioItem>
            <MenuRadioItem value="stack" closeOnClick>{tr('pictureSearch.stack')}</MenuRadioItem>
          </MenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

/** What everything is narrowed down to, each like a word in the text of the field and as high as one line of it; a tap on the cross takes it away. */
function Chips({ fixed }: { /** they can only be taken away */ fixed?: boolean }) {
  const { doc, filter, setFilter, view, setView } = useApp()
  const media = useShowsMedia()
  const chip = (key: string, icon: ReactNode, label: string, onRemove: () => void, refine?: Token, /** back into the field, to change it */ onWrite?: () => void, Menu = refine?.k === 'thing' ? RoleMenu : LikeMenu) => (
    <span key={key} className="pointer-events-auto my-px mr-1 inline-flex h-5.5 max-w-[min(14rem,calc(100%-0.25rem))] items-center gap-1 rounded-full bg-foreground/[0.1] pr-0.5 pl-1.5 align-top text-sm leading-5.5 font-medium select-none">
      {refine ? (
        <Menu token={refine}>
          {icon}
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </Menu>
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
        className="flex size-4.5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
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
      const refine = !fixed && (t.k === 'like' || t.k === 'stack' || (media && t.k === 'thing' && t.as === undefined && ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, t.id)))))
      const words = t.k === 'text' ? t.id : t.k === 'query' ? describe(doc, t.id) : ''
      return chip(tokenKey(t), words || t.k === 'kind' ? null : <TokenIcon token={t} size={16} />, tokenLabel(doc, media ? t : { ...t, role: undefined }), () => setFilter(dropToken(filter, t)), refine ? t : undefined, words ? () => setFilter({ ...dropToken(filter, t), query: [words, filter.query].filter(Boolean).join(' ') }) : undefined)
    }),
  ]
  return <>{all}</>
}

const narrowed = (f: ReturnType<typeof useApp>['filter'], view: string) => filterActive(f) || view === 'trash'

/** The piece of glass a field stands on. It grows upwards with its text; `--line` is its height with one line, the icon stays at the first one, the cross at the last. */
const glassField = 'h-auto min-h-(--line) min-w-0 flex-1 items-end gap-2 rounded-[1.5rem] [--glass-round:1.5rem]'

/** Chips and text wrap together up to three lines, then they scroll; Enter searches. Its label names it (`id`): else a press beside the field would press the first button in it. */
function Input({ id, onEnter, autoFocus, onFocus, inputRef, fixed }: { id: string; /** of the chips */ fixed?: boolean; onEnter?: () => void; autoFocus?: boolean; onFocus?: () => void; inputRef?: React.Ref<HTMLTextAreaElement> }) {
  const { filter, setFilter, view, mainView, side } = useApp()
  const clearAll = useClearAll()
  const last = filter.tokens.at(-1)
  const lines = useRef<HTMLDivElement>(null)
  // the browser follows the caret, but not when a chip was put before it, and stops a little above the end
  useEffect(() => {
    const el = lines.current, field = el?.querySelector('textarea')
    if (field && field.selectionEnd === field.value.length) el!.scrollTo({ top: el!.scrollHeight })
  }, [filter.tokens, filter.query])
  return (
    <>
      <div ref={lines} className="my-[calc((var(--line)-1.5rem)/2)] max-h-18 min-w-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]">
        <WrapInput
          id={id}
          data-search-field={side === 'main' ? '' : undefined}
          inputRef={inputRef}
          autoFocus={autoFocus}
          before={<Chips fixed={fixed} />}
          className="py-0 text-base leading-6 select-text placeholder:text-muted-foreground"
          placeholder={narrowed(filter, view) ? '' : tr('common.search')}
          aria-label={tr('common.search')}
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="sentences"
          value={filter.query}
          onFocus={onFocus}
          onValue={(query) => {
            // the finds stand under what was opened from them
            if (side === 'main' && mainView === 'search' && useUi.getState().page) useUi.getState().go({ view: 'search' })
            setFilter({ ...filter, query })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              onEnter?.()
            }
            if (e.key === 'Backspace' && !filter.query && last) setFilter(dropToken(filter, last))
          }}
        />
      </div>
      {(filter.query || narrowed(filter, view)) && (
        <IconButton className="my-[calc((var(--line)-2rem)/2)]" title={tr('common.clear-search')} onClick={clearAll}>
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

/** While a picture is looked at, that shows. */
function FieldIcon({ className }: { className: string }) {
  const busy = useReading((r) => r.busy)
  return busy ? <Loader className={cn('h-(--line) shrink-0 animate-spin self-start text-muted-foreground', className)} /> : <Search className={cn('h-(--line) shrink-0 self-start text-muted-foreground', className)} />
}

/** Desktop, at the bottom of every view, between your picture (`children`) and the filter. The finds stand above it while it is used; the view behind is already filtered. */
export function SearchField({ children }: { children?: ReactNode }) {
  const field = useId()
  const { filter, mainView } = useApp()
  const page = useUi((u) => u.page), onPage = mainView === 'search' && !page
  const commitText = useCommit()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null)
  const [marked, setMarked] = useState(-1)
  const { over, ...drop } = usePictureDrop(field)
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
      className="@container/search relative flex w-full items-end justify-center gap-2"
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
      {children}
      <GlassGroup as="label" htmlFor={field} {...drop} className={cn(glassField, 'pr-2 pl-4 [--line:3rem] @max-[13rem]/search:hidden', over && 'ring-2 ring-primary')}>
        <FieldIcon className="w-5" />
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
      </GlassGroup>
      <FilterMenu className="size-12" />
      {open && !onPage && (
        <div className={cn(glassMenu, 'glass-opens absolute bottom-[calc(100%+0.5rem)] left-1/2 z-50 w-[max(100%,28rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2 origin-bottom [--glass-from:0.94] [--glass-round:1.75rem] [&_[data-marked]]:bg-foreground/15')}>
          <GlassPane className="max-h-[min(36rem,calc(var(--seen-h)-9rem))] overflow-y-auto overscroll-contain py-1">
            <Finds onDone={close} onWrite={() => input.current?.focus()} />
          </GlassPane>
        </div>
      )}
    </div>
  )
}

/** Desktop, at the bottom of the list: narrows down only the list, right while typing. */
export function ListSearch() {
  const field = useId()
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex items-end gap-2 [&>*]:pointer-events-auto">
      <GlassGroup as="label" htmlFor={field} className={cn(glassField, 'pr-1.5 pl-3.5 [--line:2.75rem]')}>
        <Search className="h-(--line) w-4.5 shrink-0 self-start text-muted-foreground" />
        <Input id={field} />
      </GlassGroup>
      <FilterMenu className="size-11" />
    </div>
  )
}

const stopSearching = () => {
  useUi.getState().set({ searching: false })
  ;(document.activeElement as HTMLElement | null)?.blur()
}

/**
 * Phone, at the bottom of every view. While one types, the field takes the place of what stands left of it
 * (`children`), the filter becomes the way out, and what is found stands above it in a window of glass, as
 * high as it needs to be. Closing it, however that is done, leaves what was searched for.
 */
export function SearchPill({ bar, children }: { /** the box that is lifted above the keyboard */ bar: RefObject<HTMLElement | null>; children?: ReactNode }) {
  const field = useId()
  const searching = useUi((u) => u.searching), page = useUi((u) => u.page)
  const { mainView } = useApp()
  const commitText = useCommit()
  const finds = useRef<HTMLDivElement>(null)
  // the page of the search shows it all itself
  const shown = searching && !(mainView === 'search' && !page)
  useOverKeyboard(bar, searching)
  useSwipeDown(finds, stopSearching, shown)
  useEffect(() => {
    if (!searching) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && stopSearching()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searching])
  return (
    <div className="relative flex w-full items-end" data-search-bar="">
      {shown && (
        <div ref={finds} role="dialog" aria-label={tr('common.search')} className={cn(glassMenu, 'glass-opens absolute inset-x-0 bottom-[calc(100%+0.5rem)] origin-bottom [--glass-from:0.9] [--glass-round:1.75rem]')}>
          <GlassPane className="flex max-h-(--room,60dvh) flex-col overflow-hidden">
            <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-foreground/35" />
            <div data-scrolls className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pt-1 pb-1.5">
              <Finds onDone={stopSearching} onWrite={() => document.getElementById(field)?.focus()} />
            </div>
          </GlassPane>
        </div>
      )}
      <div inert={searching} className={cn('glass-fades shrink-0 transition-[width] duration-200', searching ? 'glass-gone w-0' : 'w-14')}>{children}</div>
      <GlassGroup as="label" htmlFor={field} className={cn(glassField, 'pr-2 pl-4 text-base [--line:3rem]')}>
        <FieldIcon className="w-5" />
        <Input
          fixed={searching}
          id={field}
          onFocus={() => useUi.getState().set({ searching: true })}
          onEnter={() => {
            commitText()
            stopSearching()
          }}
        />
      </GlassGroup>
      {searching ? (
        <GlassButton className="ml-2 size-12" title={tr('search.close')} aria-label={tr('search.close')} onClick={stopSearching}>
          <X className="size-5" />
        </GlassButton>
      ) : (
        <FilterMenu className="ml-2 size-12" />
      )}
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

const everyPhoto = () => library().live.filter((m) => !isDocument(m)), everyFile = () => library().live, nothing = () => []
/** Every label something in this view has, to tap: the ones chosen narrow it down. */
function LabelChoice() {
  const { doc, filter, setFilter, side, mainView } = useApp()
  useMediaVersion()
  const view = side === 'list' ? 'list' : mainView
  const counts = new Map(useLabelCounts(doc, view === 'photos' || view === 'map' ? everyPhoto : view === 'documents' ? everyFile : nothing, ['photos', 'map', 'documents'].includes(view)))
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
            <GlassButton flat on={on} key={c.id} aria-pressed={on} className="h-8 max-w-full shrink gap-1.5 px-2.5 text-sm" onClick={() => setFilter(on ? dropToken(filter, token) : { ...addToken(filter, token), query: filter.query })}>
              <span className="leading-none">{c.emoji}</span>
              <span className="truncate">{c.label}</span>
              <span className={cn('text-xs tabular-nums', on ? 'opacity-70' : 'text-muted-foreground')}>{number(counts.get(c.id) ?? 0)}</span>
            </GlassButton>
          )
        })}
      </div>
    </section>
  )
}

/** The same button in every view; its menu has what the view can be narrowed down by, the rest is greyed out under „Mehr“. */
export function FilterMenu({ className }: { className?: string }) {
  const { doc, filter, setFilter, view, setView, side, mainView } = useApp()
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
      <PopoverTrigger render={<GlassButton on={on} />} className={className} title={tr('search.filter')} aria-label={on ? tr('search.filter-active') : tr('search.filter')}>
        <ListFilter className="size-5" />
      </PopoverTrigger>
      <PopoverContent align={side === 'list' ? 'start' : 'end'} side="top" className="block max-h-[min(80dvh,var(--available-height))] w-88 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-3">
        <div className="mb-3 flex items-center justify-between px-3">
          <span className="text-base font-semibold">{tr('search.filter')}</span>
          {on && (
            <GlassButton flat className="-my-1 h-8 px-3 text-sm font-medium" onClick={clearAll}>
              {tr('common.reset')}
            </GlassButton>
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

