import { GlassButton } from '@/components/glass/GlassButton'
import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { CircleCheck, Circle, Eye, Mail, Expand, MessageCircle, PanelRight, Phone, X } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuCheckboxItem, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { docTitle } from '@/model/documents'
import { liveFacts, type Fact } from '@/model/facts'
import { knownMedia } from '@/model/mediaStore'
import { pickQuery } from '@/model/mapLinks'
import { countByKind, displayName, getThing, kindOf, propEnded, propsOf, propValue } from '@/model/ops'
import { allPicked, contactsIn, entryOf, livePicks, sortPicks } from '@/model/picks'
import { KIND } from '@/model/schema'
import { useOnlyPicture } from '@/lib/topLayer'
import { cn } from '@/lib/utils'
import { opensBeside, selectionKey, selectionOf, useUi } from '@/state/ui'
import { AreasMenu } from './AreaPicker'
import { FactDelete, FactItems } from './facts/FactMenu'
import { MapItems } from './MapLinks'
import { openFact } from './facts/open'
import { showPhoto } from './photo/open'
import { LONE_MENU, pickAt, picksOf, TEXT } from './picks'
import { SearchField, SearchPill } from './Search'
import { UserMenu } from './Settings'
import { ThingAvatar } from './ThingAvatar'
import { MenuHelp } from './Help'

// ---------------------------------------------------------------- the menu

/**
 * While a person menu is open, and for a moment after it closed, taps outside it do nothing but
 * close it: the finger that held a row lifts (its click must not open the row), and a tap beside
 * the menu must not open what lies behind it.
 */
let menusOpen = 0
let closedAt = 0
export const personMenuBusy = () => menusOpen > 0 || Date.now() - closedAt < 450
/** A context menu opened that wants this; returns what to call when it closes. */
export const holdMenu = () => {
  menusOpen++
  return () => {
    menusOpen--
    closedAt = Date.now()
  }
}
if (typeof document !== 'undefined')
  document.addEventListener(
    'click',
    (e) => {
      if (!personMenuBusy()) return
      if ((e.target as Element | null)?.closest?.('[data-slot=menu-content],[data-slot=menu-sub-content],[data-above]')) return
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )

/** Where a right click or long press happened (mouse or touch event). */
export function pointOf(e: Event | undefined): { x: number; y: number; target: Element | null } | null {
  if (!e) return null
  const t = (e as TouchEvent).touches?.[0] ?? (e as TouchEvent).changedTouches?.[0]
  const p = t ?? (e as MouseEvent)
  if (typeof p.clientX !== 'number') return null
  return { x: p.clientX, y: p.clientY, target: e.target instanceof Element ? e.target : null }
}

export type Entry = { label: string; value: string; href: string }

export function entriesOf(doc: ReturnType<typeof useApp>['doc'], id: string, key: 'tel' | 'email', scheme: 'tel' | 'sms' | 'mailto'): Entry[] {
  return propsOf(getThing(doc, id), key)
    .filter(([, p]) => !propEnded(p))
    .map(([, p]) => ({ label: wordText(doc, String(p.get('label') ?? '')), value: propValue(p).trim() }))
    .filter((e) => e.value)
    .map((e) => ({ ...e, href: scheme === 'mailto' ? `mailto:${e.value}` : `${scheme}:${e.value.replace(/[^\d+]/g, '')}` }))
}

/** One way to reach someone: one number is a plain item, several open a submenu with their labels. */
function ReachItem({ icon: Icon, title, entries }: { icon: typeof Phone; title: string; entries: Entry[] }) {
  if (!entries.length) return null
  if (entries.length === 1)
    return (
      <MenuItem render={<a href={entries[0].href} />}>
        <Icon /> {title}
      </MenuItem>
    )
  return (
    <MenuSub>
      <MenuSubTrigger>
        <Icon /> {title}
      </MenuSubTrigger>
      <MenuSubContent>
        {entries.map((e, i) => (
          <MenuItem key={i} render={<a href={e.href} />} className="py-1.5">
            {/* label and number as one block: close together, apart from the next entry */}
            <span className="grid leading-tight">
              <span>{e.label || title}</span>
              <span className="text-xs text-muted-foreground pointer-coarse:text-sm">{e.value}</span>
            </span>
          </MenuItem>
        ))}
      </MenuSubContent>
    </MenuSub>
  )
}

/** So many people are named in the menu, to take single ones out of it. */
const NAMED = 12

/** What one thing is called that is chosen: a file, an event, an entry. */
function pickName(doc: ReturnType<typeof useApp>['doc'], pick: string) {
  const { things: [thing], files: [file], entries: [entry] } = sortPicks([pick])
  if (file) return ((m) => (m ? docTitle(m) : ''))(knownMedia(file))
  const prop = entry && entryOf(doc, entry)
  return prop ? propValue(prop) : displayName(getThing(doc, thing))
}

/** For what is chosen: into an area with all of it, and to choose it or no longer; the choice as a whole is only ended next to it (PickedBar). `picks`: of any kind (model/picks.ts); `children`: what else can be done with it, between the two. */
export function PickItems({ picks, children }: { picks: string[]; children?: React.ReactNode }) {
  const { picked, togglePick } = useApp(), { things, files, entries } = sortPicks(picks), on = allPicked(picked, picks)
  return (
    <>
      {!(on && picks.length > 1) && (
        <MenuItem onClick={() => togglePick(picks, !on)}>
          {on ? <Circle /> : <CircleCheck />} {picks.length > 1 ? tr('personActions.select-all') : on ? tr('personActions.deselect') : tr('common.select')}
        </MenuItem>
      )}
      {children}
      <AreasMenu ids={things} files={files} entries={entries} />
    </>
  )
}

/** What the menu offers for one person (or organisation), for the several people of a map pin, or for whatever else is chosen. A button that opens the menu of something takes these too, so that both are the same. */
export function MenuItemsFor({ ids, extra }: { ids: string[]; extra?: (id: string) => React.ReactNode }) {
  const { doc, picked, togglePick, select } = useApp()
  const asked = livePicks(doc, ids, () => false)
  // one of several chosen ones: the menu is for all of them
  const live = picked.length > asked.length && allPicked(picked, asked) ? picked : asked
  if (!live.length) return null
  const contacts = contactsIn(doc, live)
  if (live.length > 1 || !contacts.length) {
    const fact = live.length === 1 ? liveFacts(doc).find((f) => f.id === live[0]) : undefined
    const query = live.length === 1 ? pickQuery(doc, live[0]) : null
    return (
      <>
        <MenuGroup>
          <MenuLabel className="truncate">{live.length === 1 ? pickName(doc, live[0]) || query?.text : contacts.length === live.length ? countByKind(doc, live) : tr('common.n-selected', { n: live.length })}</MenuLabel>
          {contacts.length > 1 && (
            <MenuItem onClick={() => select({ kind: 'things', ids: contacts })}>
              <Eye /> {tr('personActions.open-together')}
            </MenuItem>
          )}
          <PickItems picks={live}>
            {live.length === 1 && <OpenPick pick={live[0]} fact={fact} />}
            {fact && <FactItems fact={fact} />}
          </PickItems>
        </MenuGroup>
        {fact && <FactDelete id={fact.id} />}
        {query && <MenuSeparator />}
        {query && <MapItems query={query} />}
        {contacts.length === live.length && live.length <= NAMED && <MenuSeparator />}
        {contacts.length === live.length && live.length <= NAMED && live.map((id) => (
          <MenuCheckboxItem key={id} checked={picked.includes(id)} closeOnClick={false} onCheckedChange={(on) => togglePick([id], on)}>
            <ThingAvatar thing={getThing(doc, id)} size={20} />
            <span className="truncate">{displayName(getThing(doc, id))}</span>
          </MenuCheckboxItem>
        ))}
        <MenuHelp id={fact ? 'facts' : 'select'} />
      </>
    )
  }
  const id = live[0], on = picked.includes(id)
  const t = getThing(doc, id)
  const tel = entriesOf(doc, id, 'tel', 'tel')
  const sms = kindOf(t) === KIND.person ? entriesOf(doc, id, 'tel', 'sms') : []
  const mail = entriesOf(doc, id, 'email', 'mailto')
  return (
    <>
      <MenuGroup>
        <MenuLabel className="truncate">{displayName(t)}</MenuLabel>
        <MenuItem onClick={() => togglePick([id], !on)}>
          {on ? <Circle /> : <CircleCheck />} {on ? tr('personActions.deselect') : tr('common.select')}
        </MenuItem>
        <OpenItems id={id} />
        <AreasMenu ids={[id]} />
      </MenuGroup>
      {extra?.(id)}
      {(sms.length > 0 || tel.length > 0 || mail.length > 0) && <MenuSeparator />}
      <ReachItem icon={MessageCircle} title={tr('common.message')} entries={sms} />
      <ReachItem icon={Phone} title={tr('common.call')} entries={tel} />
      <ReachItem icon={Mail} title={tr('common.email')} entries={mail} />
      <MenuHelp id="people" />
    </>
  )
}

/** Opens the page of one thing, whatever it is, as a click on it does; on the computer also the other way round. */
function OpenItems({ id }: { id: string }) {
  const { doc, clickThing, compact, mainView } = useApp()
  const { page, openPhoto, open } = useUi()
  const it = selectionOf(kindOf(getThing(doc, id)), id)
  return (
    <>
      <MenuItem onClick={() => clickThing(id, false)}>
        <Eye /> {tr('common.open')}
      </MenuItem>
      {!compact &&
        (opensBeside(mainView) || openPhoto ? (
          <MenuItem onClick={() => open(it, 'page')}>
            <Expand /> {tr('common.open-large')}
          </MenuItem>
        ) : (
          !(page && selectionKey(page) === selectionKey(it)) && (
            <MenuItem onClick={() => open(it, 'panel')}>
              <PanelRight /> {tr('personActions.open-beside')}
            </MenuItem>
          )
        ))}
    </>
  )
}

/** The same for one pick of any kind: a photo or file opens big, a fact as the document it is. A single entry has no page. */
function OpenPick({ pick, fact }: { pick: string; fact?: Fact }) {
  const { doc, user } = useApp()
  const { things: [thing], files: [file] } = sortPicks([pick])
  if (thing && selectionOf(kindOf(getThing(doc, thing)), thing).kind !== 'things') return <OpenItems id={thing} />
  if (!file && !fact) return null
  return (
    <MenuItem onClick={() => (fact ? openFact(doc, user, fact) : showPhoto(file, { list: [file] }))}>
      <Eye /> {tr('common.open')}
    </MenuItem>
  )
}

type MenuFor = { ids: string[]; top?: React.ReactNode }

/**
 * The context menu of a person: right click, or a long press on touch screens. `ids` for a row;
 * `resolve` for an area (graph, map) that decides on opening whom the press was on – nobody: no menu.
 * It may also bring entries of its own, which stand on `top`.
 * `extra`: more entries for one person, for the place they are shown in.
 * `render` is the element that becomes the trigger (default: a div with display: contents).
 */
export function PersonContextMenu({
  ids,
  resolve,
  onOpen,
  extra,
  render,
  children,
}: {
  ids?: string[]
  resolve?: (e: Event | undefined) => string[] | MenuFor | null
  onOpen?: () => void
  extra?: (id: string) => React.ReactNode
  render?: React.ReactElement
  children?: React.ReactNode
}) {
  const [resolved, setResolved] = useState<MenuFor>({ ids: [] })
  const release = useRef<(() => void) | null>(null)
  const close = () => {
    release.current?.()
    release.current = null
  }
  // a row that scrolls away (virtual list) while its menu is open
  useEffect(() => close, [])
  return (
    <ContextMenu
      onOpenChange={(open, d) => {
        if (!open) return close()
        if (resolve) {
          const r = resolve(d.event as Event | undefined)
          const found = Array.isArray(r) ? { ids: r } : r
          if (!found?.ids.length && !found?.top) return d.cancel()
          setResolved(found)
        }
        release.current ??= holdMenu()
        onOpen?.()
      }}
    >
      <ContextMenuTrigger render={render ?? <div className="contents" />}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56 pointer-coarse:w-72">
        {resolve && resolved.top}
        {resolve && resolved.top && resolved.ids.length > 0 && <MenuSeparator />}
        <MenuItemsFor ids={resolve ? resolved.ids : (ids ?? [])} extra={extra} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

let openAt: ((ids: string[], x: number, y: number) => void) | null = null
/** Opens the menu of what is chosen at a point of the window. */
export const openMenuFor = (picks: string[], x: number, y: number) => openAt?.(picks, x, y)

const HOLD_MS = 500

/**
 * The menu of everybody and everything shown anywhere else (panels, statistics, events, photos): whatever
 * can be chosen (picks.ts), as every picture of somebody does by itself. One menu for all of them, so a
 * name costs nothing; text fields around them keep the browser's own menu.
 */
export function PersonMenus() {
  const trigger = useRef<HTMLDivElement>(null)
  const who = useRef<string[]>([])
  useEffect(() => {
    openAt = (ids, x, y) => {
      who.current = ids
      trigger.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }))
    }
    return () => {
      openAt = null
    }
  }, [])
  useEffect(() => {
    const at = (e: Event) => {
      const t = e.target instanceof Element ? e.target : null, el = pickAt(t), picks = el ? picksOf(el) : []
      // in a text that is marked, and where a link is meant, the browser's own is of more use
      if (!el || !picks.length || el.closest(LONE_MENU) || (t!.closest(TEXT) && !getSelection()?.isCollapsed)) return
      return picks
    }
    const open = (picks: string[], x: number, y: number) => {
      who.current = picks
      trigger.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }))
    }
    let hold: ReturnType<typeof setTimeout> | undefined
    let from = { x: 0, y: 0 }
    let held = false
    const stop = () => clearTimeout(hold)
    const onMenu = (e: MouseEvent) => {
      if (e.target === trigger.current) return
      const id = at(e)
      if (!id) return
      stop()
      e.preventDefault()
      e.stopPropagation()
      // Android sends this after a long press that already opened it
      if (!menusOpen) open(id, e.clientX, e.clientY)
    }
    const onTouch = (e: TouchEvent) => {
      stop()
      held = false
      const id = e.touches.length === 1 ? at(e) : undefined
      if (!id) return
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      hold = setTimeout(() => {
        held = true
        open(id, from.x, from.y)
      }, HOLD_MS)
    }
    const onMove = (e: TouchEvent) => {
      if (Math.hypot(e.touches[0].clientX - from.x, e.touches[0].clientY - from.y) > 10) stop()
    }
    // the finger lifts: no click on what is under it, which would close the menu again
    const onEnd = (e: TouchEvent) => {
      stop()
      if (held && e.cancelable) e.preventDefault()
      held = false
    }
    const on = { capture: true, passive: true }, onLast = { capture: true, passive: false }
    document.addEventListener('contextmenu', onMenu, true)
    document.addEventListener('touchstart', onTouch, on)
    document.addEventListener('touchmove', onMove, on)
    document.addEventListener('touchend', onEnd, onLast)
    document.addEventListener('touchcancel', stop, on)
    return () => {
      stop()
      document.removeEventListener('contextmenu', onMenu, true)
      document.removeEventListener('touchstart', onTouch, on)
      document.removeEventListener('touchmove', onMove, on)
      document.removeEventListener('touchend', onEnd, onLast)
      document.removeEventListener('touchcancel', stop, on)
    }
  }, [])
  return <PersonContextMenu resolve={() => (who.current.length ? who.current : null)} render={<div ref={trigger} className="hidden" />} />
}

/** Keeps iOS from selecting text while a row is held. */
export const noCallout = 'select-none [-webkit-touch-callout:none]'

// ---------------------------------------------------------------- bottom corners

/**
 * Over everything there is, whatever is shown (lib/topLayer.tsx): your picture (settings, sync) and the search
 * with the filter, in the middle of the screen: on the phone from edge to edge. Only a photo without anything over it is without them.
 */
export function BottomBar({ onMessage }: { onMessage: (m: string) => void }) {
  const { compact } = useApp()
  const searching = useUi((u) => u.searching) && compact, away = useOnlyPicture((s) => s.on)
  const bar = useRef<HTMLDivElement>(null)
  const me = <UserMenu onMessage={onMessage} className="size-12" />
  // the field grows with its text: what stands above it moves up
  useEffect(() => {
    const el = bar.current!, root = document.documentElement
    const watch = new ResizeObserver(() => root.style.setProperty('--search-h', `${el.offsetHeight}px`))
    watch.observe(el)
    return () => (watch.disconnect(), void root.style.removeProperty('--search-h'))
  }, [])
  return (
    <>
    {/* a tap beside the search closes it and does nothing else */}
    {searching && <div className="pointer-events-auto absolute inset-0 animate-in bg-black/20 duration-200 fade-in-0" onPointerDown={(e) => e.stopPropagation()} onClick={() => useUi.getState().set({ searching: false })} />}
    <div
      ref={bar}
      inert={away}
      className={cn('glass-fades absolute right-(--edge-r) bottom-(--edge-b) left-(--edge-l) scroll-mt-(--safe-t)', !compact && 'mx-auto max-w-144', away ? 'glass-gone' : '[&>*]:pointer-events-auto')}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {compact ? <SearchPill bar={bar}>{me}</SearchPill> : <SearchField>{me}</SearchField>}
    </div>
    </>
  )
}

/**
 * Above the search, only when something is chosen: how much it is. A tap opens the menu a right click on it does, with the
 * way to the panel to connect, merge or edit people together. Part of the view: what opens over that covers it.
 */
export function PickedBar() {
  const { doc, picked, clearPicked, compact, selection } = useApp()
  if (!picked.length) return null
  const contacts = contactsIn(doc, picked)
  return (
    <div
      className={cn(
        // phone: just above the pulled-down sheet, which covers it when pulled up
        'pointer-events-none absolute right-(--edge-r) left-(--edge-l) z-10 flex items-center gap-1.5 transition-[bottom] duration-200 [&>*]:pointer-events-auto',
        !compact && 'mx-auto max-w-144',
        compact && selection.kind !== 'none' ? 'bottom-[calc(var(--sheet-peek)+0.75rem)]' : 'bottom-[calc(var(--edge-b)+var(--search-h,3rem)+0.5rem)]',
      )}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <GlassButton
        tint="blue"
        className={cn('h-12 min-w-0 shrink animate-in gap-2 pr-4 text-base font-medium duration-200 zoom-in-90', contacts.length ? 'pl-1.5' : 'pl-4')}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          openMenuFor(picked, r.left + 12, r.top - 4)
        }}
      >
        {!contacts.length && <CircleCheck className="size-5 shrink-0" />}
        <span className={cn('flex shrink-0 -space-x-3', !contacts.length && 'hidden')}>
          {/* everyone here is chosen: no rings */}
          {contacts.slice(0, 3).map((id) => (
            <ThingAvatar key={id} thing={getThing(doc, id)} size={36} className="ring-2 ring-blue-600" mark={false} />
          ))}
        </span>
        <span className="truncate whitespace-nowrap">{tr('common.n-selected', { n: picked.length })}</span>
      </GlassButton>
      {/* right next to it: ends the choice */}
      <GlassButton
        tint="red"
        className="size-9 animate-in duration-200 zoom-in-90"
        title={tr('common.clear-selection')}
        aria-label={tr('common.clear-selection')}
        onClick={clearPicked}
      >
        <X className="size-4.5" bold />
      </GlassButton>
    </div>
  )
}
