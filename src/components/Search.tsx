import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { GlassPane, glassMenu } from '@/components/glass/Glass'
import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ChevronDown, CircleX, Loader, Search, X } from '@/components/icons'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useOverKeyboard, useSwipeDown } from '@/hooks/useSearchPlace'
import { cn } from '@/lib/utils'
import { dropToken, EMPTY_FILTER, filterActive, sameToken, tokenLabel, type MediaRole, type Token } from '@/model/filter'
import { categoryOf, getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { describe } from '@/model/searchSays'
import { useUi } from '@/state/ui'
import { LinkMark } from './Mark'
import { Choices, FieldChip, likeTyped, tagIn } from './Choices'
import { Finds, ROLES, TokenIcon, tokenKey, useCommit, useShowsMedia } from './Finds'
import { usePictureDrop, useReading } from './photo/pictureSearch'
import { useSlot, useViewChoices } from './viewChoices'
import { WrapInput } from './WrapInput'

/*
 * One search for every view, which is its filter too; on desktop the list next to it has its own (`side`).
 * What was chosen stands as chips in the field and stays when the view changes. The window at the field offers
 * what the open view can be narrowed down by right now (viewChoices.tsx), and leads to what it can show or
 * hide (FilterOptions).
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
  const media = useShowsMedia(), fewer = useFewerFiles()
  const chip = (key: string, icon: ReactNode, label: string, onRemove: () => void, refine?: Token, /** back into the field, to change it */ onWrite?: () => void, Menu = refine?.k === 'thing' ? RoleMenu : LikeMenu) => (
    <FieldChip key={key} label={label} onRemove={onRemove}>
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
    </FieldChip>
  )
  const all = [
    ...(view === 'trash' ? [chip('trash', null, tr('search.trash'), () => setView('all'))] : []),
    ...(fewer ? [chip('files', null, tr('everything.kinds'), showAllFiles)] : []),
    ...(filter.coreOnly ? [chip('core', null, tr('search.core'), () => setFilter({ ...filter, coreOnly: false }))] : []),
    ...filter.categories.map((id) => {
      const c = categoryOf(doc, id)
      return chip(id, <LinkMark c={c} className="ml-1" />, c.label, () => setFilter({ ...filter, categories: filter.categories.filter((x) => x !== id) }))
    }),
    ...filter.tokens.map((t) => {
      const refine = !fixed && (t.k === 'like' || t.k === 'stack' || (media && t.k === 'thing' && t.as === undefined && ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, t.id)))))
      if (t.k === 'orgCategory') return chip(tokenKey(t), null, `#${tokenLabel(doc, t)}`, () => setFilter(dropToken(filter, t)))
      const words = t.k === 'text' ? t.id : t.k === 'query' ? describe(doc, t.id) : ''
      return chip(tokenKey(t), words || t.k === 'kind' ? null : <TokenIcon token={t} size={16} />, tokenLabel(doc, media ? t : { ...t, role: undefined }), () => setFilter(dropToken(filter, t)), refine ? t : undefined, words ? () => setFilter({ ...dropToken(filter, t), query: [words, filter.query].filter(Boolean).join(' ') }) : undefined)
    }),
  ]
  return <>{all}</>
}

const showAllFiles = () => useUi.getState().set({ docsHidden: [], partsHidden: [] })
/** Whether the open view leaves out some kinds of what it could show: the grid and the list of the address book. */
function useFewerFiles() {
  const { side, mainView } = useApp()
  return useUi((u) => u.docsHidden.length + u.partsHidden.length > 0) && side === 'main' && (mainView === 'documents' || mainView === 'contacts')
}
const narrowed = (f: ReturnType<typeof useApp>['filter'], view: string) => filterActive(f) || view === 'trash'

/** The piece of glass a field stands on. It grows upwards with its text; `--line` is its height with one line, the icon stays at the first one, the cross at the last. */
const glassField = 'h-auto min-h-(--line) min-w-0 flex-1 items-end gap-2 rounded-[1.5rem] [--glass-round:1.5rem]'

/** Chips and text wrap together up to three lines, then they scroll; Enter searches. Its label names it (`id`): else a press beside the field would press the first button in it. */
function Input({ id, onEnter, autoFocus, onFocus, inputRef, fixed }: { id: string; /** of the chips */ fixed?: boolean; onEnter?: () => void; autoFocus?: boolean; onFocus?: () => void; inputRef?: React.Ref<HTMLTextAreaElement> }) {
  const { filter, setFilter, view, mainView, side } = useApp()
  const clearAll = useClearAll(), full = useFewerFiles() || narrowed(filter, view)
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
          placeholder={full ? '' : tr('common.search')}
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
      {(filter.query || full) && (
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
    if (mainView === 'documents' || mainView === 'contacts') showAllFiles()
  }
}

/** While a picture is looked at, that shows. */
function FieldIcon({ className }: { className: string }) {
  const busy = useReading((r) => r.busy)
  return busy ? <Loader className={cn('h-(--line) shrink-0 animate-spin self-start text-muted-foreground', className)} /> : <Search className={cn('h-(--line) shrink-0 self-start text-muted-foreground', className)} />
}

/**
 * Desktop: the window above a field. A press outside closes it, the arrow keys mark something in it
 * (`within`: where that stands) and Enter takes it. The menus that open from it belong to it.
 */
function useWindow(open: boolean, setOpen: (open: boolean) => void, onEnter?: () => void, within?: () => ParentNode | null) {
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null)
  const { filter } = useApp()
  const close = () => {
    setOpen(false)
    input.current?.blur()
  }
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && !document.querySelector('[data-slot=menu-content]') && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const rows = () => [...((within?.() ?? box.current)?.querySelectorAll<HTMLElement>('[data-find] > button:first-child') ?? [])]
  const markedIn = (all: HTMLElement[]) => all.findIndex((el) => el.parentElement!.hasAttribute('data-marked'))
  const mark = (all: HTMLElement[], at: number) => {
    all.forEach((el, i) => el.parentElement!.toggleAttribute('data-marked', i === at))
    all[at]?.scrollIntoView({ block: 'nearest' })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => mark(rows(), -1), [filter.query])
  const enter = () => {
    const all = rows(), at = markedIn(all)
    if (at >= 0) return all[at].click()
    onEnter?.()
    close()
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const all = rows()
      if (all.length) mark(all, Math.min(all.length - 1, Math.max(-1, markedIn(all) + (e.key === 'ArrowDown' ? 1 : -1))))
    }
  }
  return { box, input, close, enter, onKeyDown }
}
const windowClass = cn(glassMenu, 'glass-opens absolute bottom-[calc(100%+0.5rem)] z-50 origin-bottom [--glass-from:0.94] [--glass-round:1.75rem] [&_[data-marked]]:bg-foreground/15')
const paneClass = 'max-h-[min(36rem,calc(var(--seen-h)-9rem))] overflow-y-auto overscroll-contain py-1'
const setOpen = (open: boolean) => useSlot.setState({ open })

/** Desktop, at the bottom of every view, next to your picture (`children`). What it can be narrowed down by and what is found stands above it while it is used; the view behind is already filtered. */
export function SearchField({ children }: { children?: ReactNode }) {
  const field = useId()
  const { mainView } = useApp()
  const page = useUi((u) => u.page), onPage = mainView === 'search' && !page
  const commitText = useCommit(), open = useSlot((s) => s.open)
  const { box, input, close, enter, onKeyDown } = useWindow(open, setOpen, commitText, () => (onPage ? document.querySelector('[data-finds]') : null))
  const { over, ...drop } = usePictureDrop(field)
  useEffect(() => () => setOpen(false), [])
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
  }, [input])
  return (
    <div ref={box} className="@container/search relative flex w-full items-end justify-center gap-2" onKeyDown={onKeyDown}>
      {children}
      <GlassGroup as="label" htmlFor={field} {...drop} onClick={() => setOpen(true)} className={cn(glassField, 'pr-2 pl-4 [--line:3rem] @max-[9rem]/search:hidden', over && 'ring-2 ring-primary')}>
        <FieldIcon className="w-5" />
        <Input id={field} inputRef={input} onFocus={() => setOpen(true)} onEnter={enter} />
      </GlassGroup>
      {open && !onPage && (
        <div className={cn(windowClass, 'left-1/2 w-[max(100%,28rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2')}>
          <GlassPane className={paneClass}>
            <Finds onDone={close} onWrite={() => input.current?.focus()} />
          </GlassPane>
        </div>
      )}
    </div>
  )
}

/** Desktop, at the bottom of the list: narrows down only the list, right while typing. What it can be narrowed down by stands above it. */
export function ListSearch() {
  const field = useId(), { filter } = useApp()
  const [open, setOpen] = useState(false)
  const { box, input, enter, onKeyDown } = useWindow(open, setOpen)
  return (
    <div ref={box} className="pointer-events-none absolute inset-x-3 bottom-3 z-20 [&>*]:pointer-events-auto" onKeyDown={onKeyDown}>
      <GlassGroup as="label" htmlFor={field} onClick={() => setOpen(true)} className={cn(glassField, 'pr-1.5 pl-3.5 [--line:2.75rem]')}>
        <Search className="h-(--line) w-4.5 shrink-0 self-start text-muted-foreground" />
        <Input id={field} inputRef={input} onFocus={() => setOpen(true)} onEnter={enter} />
      </GlassGroup>
      {open && <ListChoices typed={filter.query} />}
    </div>
  )
}
function ListChoices({ typed }: { typed: string }) {
  const all = useViewChoices(), entries = typed.trim() ? likeTyped(all, tagIn(typed) || typed) : all
  if (!entries.length) return null
  return (
    <div className={cn(windowClass, 'inset-x-0')}>
      <GlassPane className={paneClass}>
        <Choices entries={entries} />
      </GlassPane>
    </div>
  )
}

const stopSearching = () => {
  useUi.getState().set({ searching: false })
  ;(document.activeElement as HTMLElement | null)?.blur()
}

/**
 * Phone, at the bottom of every view. While one types, the field takes the place of what stands left of it
 * (`children`), the way out appears at its right, and what the view can be narrowed down by, or what is
 * found, stands above it in a window of glass, as high as it needs to be. Closing it, however that is done, leaves what was searched for.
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
      {searching && (
        <GlassButton className="ml-2 size-12" title={tr('search.close')} aria-label={tr('search.close')} onClick={stopSearching}>
          <X className="size-5" />
        </GlassButton>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- what a view shows and hides

/** For an option that leads somewhere else. */
export const closeFilter = () => {
  setOpen(false)
  stopSearching()
}

/** What the open view can show and hide: an entry in the window of its search, with this name, leads there. */
export function FilterOptions({ title = tr('search.options'), children }: { title?: string; children: ReactNode }) {
  const el = useSlot((s) => s.el)
  useEffect(() => {
    useSlot.setState({ options: title })
    return () => useSlot.setState({ options: null })
  }, [title])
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
/** Some of them, with or without a heading. */
export function FilterGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h3 className="px-3 pt-1 pb-0.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>}
      <div className="[&>*]:rounded-xl">{children}</div>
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
