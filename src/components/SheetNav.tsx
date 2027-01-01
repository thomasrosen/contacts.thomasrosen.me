import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Image, Languages, Lightbulb, MapPin, MapPinned, Users, X, CircleCheck } from '@/components/icons'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel } from '@/components/ui/menu'
import { useApp, type AppCtx, type Selection } from '@/context'
import { editedId, startEditing, stopEditing, useEditing, usePageIs } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { helpOf } from '@/help'
import { FONT_FAMILY, textWidth } from '@/lib/textWidth'
import { closeDialogs, useDialogs, useOnlyPicture } from '@/lib/topLayer'
import { cn } from '@/lib/utils'
import { facetLabel } from '@/model/address'
import { areaText } from '@/model/area'
import { tokenLabel } from '@/model/filter'
import { languageLabel } from '@/model/languages'
import { isDocument, isPicture, isVideo } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { displayName, getThing, kindOf, resolveWho } from '@/model/ops'
import { placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { albumsBefore, beside, isPage, photoPageOf, stepOf, useUi, type Step } from '@/state/ui'
import { calendarTitle } from './calendarPlace'
import { lifeTitle } from './LifePage'
import { SelectionMark } from './PlaceParts'
import { MAIN_VIEWS, roundButton } from './MainViewSwitch'
import { noCallout } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { TopFade } from './TopFade'
import { WindowDots } from './WindowDots'

/** The name of what the sheet or a page shows: in its header and in the lists of the back and forward buttons. */
export function selectionTitle(doc: Y.Doc, s: Selection): string {
  switch (s.kind) {
    case 'none':
      return ''
    case 'photo':
      return mediaOf(s.id)?.props.title || (mediaOf(s.id) && !isPicture(mediaOf(s.id)!) ? (isVideo(mediaOf(s.id)!) ? tr('common.video') : tr('common.file')) : tr('common.photo'))
    case 'things':
      return s.ids.length === 1 ? displayName(getThing(doc, s.ids[0])) : tr('common.n-selected', { n: s.ids.length })
    case 'place': {
      const t = getThing(doc, s.id)
      return t && kindOf(t) === KIND.place ? placeTitle(placeInfo(doc, s.id, t)) : displayName(t)
    }
    case 'event':
    case 'orgCategory':
    case 'topic':
    case 'task':
      return displayName(getThing(doc, s.id))
    case 'pair':
      return `${displayName(getThing(doc, s.a))} & ${displayName(getThing(doc, s.b))}`
    case 'adr':
      return facetLabel(s.facet, s.parts)
    case 'area':
      return areaText(s.id)
    case 'life':
      return tr('life.of', { what: lifeTitle(doc, s.of), who: displayName(getThing(doc, s.id)) })
    case 'lang':
      return languageLabel(s.tag, s.custom)
    case 'places':
      return tr('common.places')
    case 'help':
      return helpOf(s.id)?.title ?? tr('help.title')
  }
}

function EntryIcon({ s }: { s: Selection }) {
  const { doc } = useApp()
  if (s.kind === 'life') return <ThingAvatar thing={getThing(doc, s.id)} size={24} />
  if (s.kind === 'things' && s.ids.length === 1) return <ThingAvatar thing={getThing(doc, s.ids[0])} size={24} />
  if (s.kind === 'place' || s.kind === 'orgCategory') return <SelectionMark id={s.id} />
  return <RoundIcon icon={s.kind === 'event' ? CalendarDays : s.kind === 'photo' ? Image : s.kind === 'adr' || s.kind === 'area' ? MapPin : s.kind === 'places' ? MapPinned : s.kind === 'lang' ? Languages : s.kind === 'topic' ? Lightbulb : s.kind === 'task' ? CircleCheck : s.kind === 'help' ? CircleHelp : Users} />
}
const RoundIcon = ({ icon: Icon }: { icon: typeof Users }) => (
  <span className="flex size-6 items-center justify-center rounded-full bg-muted text-muted-foreground">
    <Icon className="size-3.5" />
  </span>
)

const LONG_PRESS_MS = 450

type Entry = { icon: ReactNode; title: string }

/**
 * Back or forward, like in Safari: a tap goes one step (animated), a long press (finger or mouse)
 * or a right click lists every step in that direction, nearest first, to jump to. `room`: how wide the
 * name of where it leads may be, 0 for none.
 */
function StepButton({ dir, entries, onGo, room = 0 }: { dir: 'back' | 'forward'; entries: Entry[]; onGo: (steps: number) => void; room?: number }) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  const next = entries[0], back = dir === 'back', word = back ? tr('sheetNav.back-to') : tr('sheetNav.forward-to')
  const label = next ? `${word} ${next.title}` : back ? tr('common.back') : tr('sheetNav.forward')
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o, d) => {
        // the button itself does not toggle the list: a tap goes a step, a long press opens it
        if (d.reason === 'trigger-press') return
        setOpen(o)
      }}
    >
      <DropdownMenuTrigger
        render={<GlassButton />}
        className={cn('h-(--ctl) min-w-(--ctl) disabled:text-muted-foreground/40', next && room > 0 && 'pl-2', noCallout)}
        disabled={!next}
        title={label}
        aria-label={label}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          longPressed.current = false
          stop()
          timer.current = setTimeout(() => {
            longPressed.current = true
            navigator.vibrate?.(10)
            setOpen(true)
          }, LONG_PRESS_MS)
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => {
          e.preventDefault()
          stop()
          setOpen(true)
        }}
        onClick={() => {
          if (longPressed.current) return void (longPressed.current = false)
          if (open) setOpen(false)
          else onGo(1)
        }}
      >
        {back ? <ChevronLeft className="size-6 shrink-0" /> : <ChevronRight className="size-6 shrink-0" />}
        {next && room > 0 && (
          <span className="truncate pr-4 pl-0.5 text-base font-medium" style={{ maxWidth: room + LABEL_PAD }}>
            {next.title}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <MenuGroup>
          <MenuLabel>{word}</MenuLabel>
          {entries.map((e, i) => (
            <MenuItem key={i} onClick={() => onGo(i + 1)}>
              {e.icon}
              <span className="min-w-0 flex-1 truncate">{e.title}</span>
            </MenuItem>
          ))}
        </MenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What the back button has besides the name, and of that the padding of the name (pl-0.5 pr-4), in px. */
const BESIDE_LABEL = 50, LABEL_PAD = 18
/** A name is cut off rather than shown whole beyond this, and left out when less than this of it would be seen. */
const LABEL_MOST = 180, LABEL_LEAST = 72
/** Desktop: back and forward side by side, without a name, in px. */
export const STEPS_WIDTH = 104

/** How wide something would like to be: its words may be cut off right now. */
const wants = (el: HTMLElement) => el.offsetWidth + Math.max(0, ...[...(el.matches('.truncate') ? [el] : []), ...el.querySelectorAll<HTMLElement>('.truncate, input')].map((x) => x.scrollWidth - x.clientWidth))

type Place = {
  level: number
  /** in the corner of a floating card instead of the screen's */
  card: boolean
  gone: boolean
  /** how wide the name of where back leads may be, and whether a forward button without anywhere to go has to give way */
  room: number
  tight: boolean
  back?: () => void
}
/** Where the floating buttons may stand now, and what those places need to know of them: what back leads to, and that there is a way on. */
const usePlaces = create<{ all: Record<string, Place>; title: string; ahead: boolean }>(() => ({ all: {}, title: '', ahead: false }))

/**
 * The room for back and forward at the left of a bar (its first child). They are not in it: there is one pair for
 * everything that is seen, over all of it (StepsBar). It stands where the place with the highest `level` is, and back says
 * where it leads when the others in that bar leave room for that: they come first.
 * `onBack`: on an open photo or file, which has more to do on one step back. `gone`: nothing is to be over it now. `off`: room, but not for now.
 */
export function StepsPlace({ level, card = false, gone = false, off = false, onBack, className }: { level: number; card?: boolean; gone?: boolean; off?: boolean; onBack?: () => void; className?: string }) {
  const { compact } = useApp()
  const box = useRef<HTMLSpanElement>(null), id = useId(), back = useRef(onBack)
  const title = usePlaces((p) => p.title), ahead = usePlaces((p) => p.ahead)
  useLayoutEffect(() => {
    back.current = onBack
  })
  const own = !!onBack
  useLayoutEffect(() => {
    if (off) return
    const el = box.current!, bar = el.parentElement!, others = ([...bar.children] as HTMLElement[]).filter((x) => x !== el && getComputedStyle(x).position !== 'absolute')
    const measure = () => {
      const css = getComputedStyle(bar), gap = parseFloat(css.columnGap) || 0
      const rest = bar.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - others.reduce((sum, x) => sum + gap + wants(x), 0)
      const button = el.offsetHeight, tight = rest < 2 * button + 8, two = ahead || (!compact && !tight)
      const free = rest - BESIDE_LABEL - (two ? button + 8 : 0), whole = Math.ceil(textWidth(title, `500 16px ${FONT_FAMILY}`)) + 1
      const room = title && free >= Math.min(whole, LABEL_LEAST) ? Math.floor(Math.min(whole, free, LABEL_MOST)) : 0
      const { all } = usePlaces.getState(), was = all[id]
      if (was && was.level === level && was.card === card && was.gone === gone && was.room === room && was.tight === tight && !!was.back === own) return
      usePlaces.setState({ all: { ...all, [id]: { level, card, gone, room, tight, back: own ? () => back.current?.() : undefined } } })
    }
    const watch = new ResizeObserver(measure)
    for (const x of [bar, ...others]) watch.observe(x)
    measure()
    return () => watch.disconnect()
  })
  useLayoutEffect(() => {
    if (off) return
    return () => usePlaces.setState(({ all: { [id]: _, ...all } }) => ({ all }))
  }, [id, off])
  return <span ref={box} aria-hidden className={cn('h-(--ctl) shrink-0', off ? 'w-(--ctl)' : 'w-(--nav-w,var(--ctl))', className)} />
}

const PHOTO_PAGES = { all: tr('common.photos'), albums: tr('common.albums'), unnamed: tr('common.unnamed') }

/** What was opened last at a step: what is small next to the rest, else what is big. Null: a view with nothing open. */
const openAt = (s: Step): Selection | null => beside(s) ?? (s.photo ? { kind: 'photo', id: s.photo } : s.page)

/** What a step is called: after what was opened last in it, else its view; photos that are narrowed down after what they are narrowed down to. */
function stepTitle(doc: Y.Doc, s: Step): string {
  const open = openAt(s)
  if (open) return selectionTitle(doc, open)
  if (s.view === 'photos') {
    const shown = photoPageOf(s)
    return (shown === 'all' && (s.trash ? tr('search.trash') : s.filter.tokens.map((t) => tokenLabel(doc, t)).join(', '))) || PHOTO_PAGES[shown]
  }
  return s.view === 'events' && s.calendar ? calendarTitle(s.calendar) : (MAIN_VIEWS.find((x) => x.key === s.view) ?? MAIN_VIEWS[0]).title
}

/**
 * Back and forward, one pair for everything that is seen, with one list of all steps. Like the search it
 * floats over everything (lib/topLayer.tsx), always at the top left; whatever is there leaves room for it (StepsPlace).
 * Phone: a dialog fills the screen and has its own way out at that spot, so they are away meanwhile.
 */
export function StepsBar() {
  const { doc, compact } = useApp()
  const ui = useUi(), here = stepOf(ui), { page, past, future } = ui
  const { goBack, goForward } = useUi.getState()
  const place = usePlaces((p) => Object.values(p.all).reduce<Place | undefined>((top, x) => (top && top.level > x.level ? top : x), undefined))
  const bare = useOnlyPicture((s) => s.on), dialog = useDialogs((s) => s.n > 0)
  const entry = (s: Step): Entry => {
    const open = openAt(s)
    return { icon: open ? <EntryIcon s={open} /> : <RoundIcon icon={(MAIN_VIEWS.find((x) => x.key === s.view) ?? MAIN_VIEWS[0]).icon} />, title: stepTitle(doc, s) }
  }
  const albums = albumsBefore(here, past)
  // a page without a way to it (kept from an older version): back to its view
  const under = !past.length && (here.photo || (page && compact)) ? [entry({ ...here, panel: [], photo: '', page: here.photo ? page : null })] : []
  const back = [...(albums ? [entry(albums)] : []), ...past.map(entry).reverse(), ...under], ahead = future.map(entry)
  const title = back[0]?.title ?? '', more = ahead.length > 0, two = more || (!compact && !place?.tight)
  useLayoutEffect(() => usePlaces.setState({ title, ahead: more }), [title, more])
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!, root = document.documentElement
    const watch = new ResizeObserver(() => root.style.setProperty('--nav-w', `${el.offsetWidth}px`))
    watch.observe(el)
    return () => (watch.disconnect(), void root.style.removeProperty('--nav-w'))
  }, [])
  const away = bare || !!place?.gone || (compact && dialog)
  /** What lies over everything makes room for where one goes. */
  const going = (go: () => void) => (closeDialogs(), go())
  return (
    <div
      ref={box}
      data-steps
      inert={away}
      className={cn(
        'glass-fades absolute flex h-(--ctl) w-fit gap-2 transition-[top,left] duration-200',
        compact
          ? 'top-[calc(var(--seen-t)+var(--safe-t)+0.5rem)] left-(--edge-l) [--ctl:2.75rem]'
          : place?.card
            ? 'top-[calc(var(--safe-t)+1.5rem)] left-[calc(var(--safe-l)+1.5rem)] [--ctl:2.75rem]'
            : 'top-(--edge-t) left-(--edge-l) [--ctl:3rem]',
        away ? 'glass-gone' : '[&>*]:pointer-events-auto',
      )}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {(back.length > 0 || two) && <StepButton dir="back" entries={back} onGo={(n) => going(() => (n > 1 ? goBack(past.length - n + (albums ? 1 : 0)) : place?.back ? place.back() : goBack()))} room={place?.room} />}
      {two && <StepButton dir="forward" entries={ahead} onGo={(n) => going(() => goForward(n - 1))} />}
    </div>
  )
}

const wordButton = 'h-11 shrink-0 px-4 text-base font-medium'

/** „Bearbeiten“ of the page in the big area: the panel comes for it. */
export function EditPageButton({ page, className }: { page: Selection | null; className?: string }) {
  const { doc } = useApp()
  const id = page ? editedId(page) : ''
  const open = useUi((u) => !!id && u.history.some((s) => editedId(s) === id))
  if (!id || open || getThing(doc, id)?.get('deletedAt')) return null
  return (
    <GlassButton className={cn(wordButton, className)} onClick={() => startEditing(id, true)}>
      {tr('common.edit')}
    </GlassButton>
  )
}

/** Phone, on top of a page: room for the way back, its title, edit. Stays while the page scrolls. */
export function PageHeader({ page, className }: { page: Selection; className?: string }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 200 })
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-3', className)}>
      <TopFade className="-z-1 h-full" />
      <StepsPlace level={1} />
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{selectionTitle(doc, page)}</span>
      <span className="flex justify-self-end">
        <EditPageButton page={page} />
      </span>
    </div>
  )
}

/** Closes the panel; what is seen then is where the way back leads on from. `swiped`: it was pulled off the screen of a phone, so nothing may stay in it. */
export function closeSheet(swiped = false) {
  const { navigate, set } = useUi.getState()
  navigate({ kind: 'none' })
  // what is known about a file stands in the sheet too
  const { openPhoto, history } = useUi.getState(), m = openPhoto ? mediaOf(openPhoto) : undefined
  if (swiped && m && isDocument(m)) set({ history: history.filter((s) => s.kind !== 'photo') })
}

/** Top of the panel: close, the title of what is open, big and edit (right). Sized like the list's header. Phone: pulled all the way up, the way back floats at the left of it; it is swiped away. */
export function SheetHeader({ className }: { className?: string }) {
  const { doc, selection, history, compact, sheetSnap } = useApp()
  const { goBack, swap } = useUi.getState(), left = useUi((u) => u.side === 'left' && !u.openPhoto) && !compact
  // the title follows while the name is typed
  useDocVersion(doc, { throttleMs: 200 })
  const one = editedId(selection)
  const editing = useEditing(one), mirrors = usePageIs(one)
  // an event in the panel is always open for editing
  const editable = !!one && (selection.kind === 'things' || mirrors) && !getThing(doc, one)?.get('deletedAt')
  const close = (
    <GlassButton className={roundButton} title={tr('sheetNav.close-esc')} aria-label={tr('common.close')} onClick={() => closeSheet()}>
      <X className="size-5" />
    </GlassButton>
  )
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 items-center gap-2', left ? 'flex' : 'grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)]', className)}>
      <TopFade className="-z-1 h-full" />
      {compact ? (
        <StepsPlace level={3} off={sheetSnap !== 'full'} className="[--ctl:2.75rem]" />
      ) : (
        <>
          {left && <StepsPlace level={1} card className="[--ctl:2.75rem]" />}
          <WindowDots onClose={() => closeSheet()} onExpand={!mirrors && isPage(selection) ? swap : undefined} />
        </>
      )}
      <span className={cn('min-w-0 truncate px-1 text-lg font-semibold', left ? 'flex-1' : 'text-center')}>{selectionTitle(doc, selection)}</span>
      <span className="flex gap-2 justify-self-end">
        {/* a connection is only ever edited */}
        {selection.kind === 'pair' && (
          <GlassButton on className={wordButton} onClick={() => (history.length > 1 ? goBack() : closeSheet())}>
            {tr('common.done')}
          </GlassButton>
        )}
        {editable && (
          <GlassButton on={editing} className={wordButton} onClick={() => (editing ? stopEditing(one) : startEditing(one, false))}>
            {editing ? tr('common.done') : tr('common.edit')}
          </GlassButton>
        )}
        {/* a swipe does it; this is for keyboards and screen readers */}
        {compact && <span className="sr-only focus-within:not-sr-only">{close}</span>}
      </span>
    </div>
  )
}

/** What the big area shows as a page. Desktop: the address book opens at one's own card, and the places stand next to the map. */
export function useShownPage({ doc, user, compact, mainView }: Pick<AppCtx, 'doc' | 'user' | 'compact' | 'mainView'>): Selection | null {
  const page = useUi((u) => u.page), id = resolveWho(doc, user)
  if (compact) return page
  return page ?? (mainView === 'contacts' && id ? own(id) : null)
}
const owns = new Map<string, Selection>()
/** the same object each time */
function own(id: string): Selection {
  if (!owns.has(id)) owns.set(id, { kind: 'things', ids: [id] })
  return owns.get(id)!
}
