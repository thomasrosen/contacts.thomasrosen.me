import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Image, Languages, Lightbulb, MapPin, MapPinned, Expand, Users, X, CircleCheck } from '@/components/icons'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp, type AppCtx, type Selection } from '@/context'
import { editedId, startEditing, stopEditing, useEditing, usePageIs } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { helpOf } from '@/help'
import { FONT_FAMILY, textWidth } from '@/lib/textWidth'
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
import { albumsBefore, below, isPage, photoPageOf, stepOf, useUi, type Step } from '@/state/ui'
import { calendarTitle } from './calendarPlace'
import { lifeTitle } from './LifePage'
import { SelectionMark } from './PlaceParts'
import { MAIN_VIEWS, roundButton } from './MainViewSwitch'
import { noCallout } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { TopFade } from './TopFade'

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
function StepButton({ dir, entries, onGo, onClose, room = 0 }: { dir: 'back' | 'forward'; entries: Entry[]; onGo: (steps: number) => void; onClose?: () => void; room?: number }) {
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
        {onClose && (
          <>
            <MenuSeparator />
            <MenuItem onClick={onClose}>
              <span className="flex size-6 items-center justify-center">
                <X className="size-4.5" />
              </span>
              {tr('common.close')}
            </MenuItem>
          </>
        )}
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

/**
 * Back and forward, each a button of its own, at the left of a bar (its first child). Back says where it
 * leads when the others in the bar leave room for that: they come first. `first`: instead of back, while there is nothing to go back to.
 */
function StepButtons({ back, ahead, forward, first, onBack, onForward, onClose, className }: { back: Entry[]; ahead: Entry[]; forward?: boolean; first?: ReactNode; onBack: (steps: number) => void; onForward: (steps: number) => void; onClose?: () => void; className?: string }) {
  const box = useRef<HTMLSpanElement>(null), [room, setRoom] = useState(0)
  // a forward button with nowhere to go gives way first
  const [tight, setTight] = useState(false)
  const title = back[0]?.title ?? '', two = (forward && !tight) || ahead.length > 0
  useLayoutEffect(() => {
    const el = box.current!, bar = el.parentElement!, others = ([...bar.children] as HTMLElement[]).filter((x) => x !== el && getComputedStyle(x).position !== 'absolute')
    const measure = () => {
      const css = getComputedStyle(bar), gap = parseFloat(css.columnGap) || 0
      const rest = bar.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - others.reduce((sum, x) => sum + gap + wants(x), 0)
      const button = el.offsetHeight, free = rest - BESIDE_LABEL - (two ? button + 8 : 0)
      setTight(rest < 2 * button + 8)
      const whole = Math.ceil(textWidth(title, `500 16px ${FONT_FAMILY}`)) + 1
      setRoom(title && free >= Math.min(whole, LABEL_LEAST) ? Math.floor(Math.min(whole, free, LABEL_MOST)) : 0)
    }
    const watch = new ResizeObserver(measure)
    for (const x of [bar, ...others]) watch.observe(x)
    measure()
    return () => watch.disconnect()
  })
  return (
    <span ref={box} className={cn('flex h-(--ctl) w-fit gap-2', className)}>
      {!back.length && first ? first : <StepButton dir="back" entries={back} onGo={onBack} onClose={onClose} room={room} />}
      {two && <StepButton dir="forward" entries={ahead} onGo={onForward} />}
    </span>
  )
}

const PHOTO_PAGES = { all: tr('common.photos'), albums: tr('common.albums'), unnamed: tr('common.unnamed') }

/** What a step of the big area is called: what is open in it, else its view; photos that are narrowed down after what they are narrowed down to. */
function stepTitle(doc: Y.Doc, s: Step): string {
  const page: Selection | null = s.photo ? { kind: 'photo', id: s.photo } : s.page
  if (page) return selectionTitle(doc, page)
  if (s.view === 'photos') {
    const shown = photoPageOf(s)
    return (shown === 'all' && (s.trash ? tr('search.trash') : s.filter.tokens.map((t) => tokenLabel(doc, t)).join(', '))) || PHOTO_PAGES[shown]
  }
  return s.view === 'events' && s.calendar ? calendarTitle(s.calendar) : (MAIN_VIEWS.find((x) => x.key === s.view) ?? MAIN_VIEWS[0]).title
}

/** The way of the big area, through views and pages. `forward`: also when there is nothing to go on to. `onBack`: on an open photo or file, which has more to do on one step back. */
export function MainNav({ className, forward, onBack }: { className?: string; forward?: boolean; onBack?: () => void }) {
  const { doc, compact } = useApp()
  const ui = useUi(), { page } = ui
  // the header under an open photo stays as it was
  const { here, past } = onBack ? { here: stepOf(ui), past: ui.past } : below(ui), future = !onBack && ui.openPhoto ? [] : ui.future
  const { goBack, goForward } = useUi.getState()
  const entry = (s: Step): Entry => {
    const page: Selection | null = s.photo ? { kind: 'photo', id: s.photo } : s.page
    return { icon: page ? <EntryIcon s={page} /> : <RoundIcon icon={(MAIN_VIEWS.find((x) => x.key === s.view) ?? MAIN_VIEWS[0]).icon} />, title: stepTitle(doc, s) }
  }
  const albums = albumsBefore(here, past)
  // a page without a way to it (kept from an older version): back to its view
  const under = !past.length && (here.photo || (page && compact)) ? [entry({ ...here, photo: '', page: here.photo ? page : null })] : []
  const back = [...(albums ? [entry(albums)] : []), ...past.map(entry).reverse(), ...under], ahead = future.map(entry)
  // the bar keeps its places
  if (!forward && !back.length && !ahead.length) return <span />
  return <StepButtons back={back} ahead={ahead} forward={forward} onBack={(n) => (n > 1 ? goBack(past.length - n + (albums ? 1 : 0)) : onBack ? onBack() : goBack())} onForward={(n) => goForward(n - 1)} className={className} />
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

/** Phone, on top of a page: the way back, its title, edit. Stays while the page scrolls. */
export function PageHeader({ page, className }: { page: Selection; className?: string }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 200 })
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-3', className)}>
      <TopFade className="-z-1 h-full" />
      <MainNav />
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{selectionTitle(doc, page)}</span>
      <span className="flex justify-self-end">
        <EditPageButton page={page} />
      </span>
    </div>
  )
}

/** Phone: closes the sheet. `swiped`: it was pulled off the screen, so nothing may stay in it. */
export function closeSheet(swiped = false) {
  const { openPhoto, history, navigate, set } = useUi.getState(), m = openPhoto ? mediaOf(openPhoto) : undefined
  // opened from a photo that is still there: back to what is known about it, which for a file stands in the sheet too
  const photo = openPhoto && history.at(-1)?.kind !== 'photo' && !(swiped && m && isDocument(m)) ? history.findLastIndex((s) => s.kind === 'photo') : -1
  if (photo < 0) navigate({ kind: 'none' })
  else set({ history: history.slice(0, photo + 1), ahead: [], dir: -1 })
}

/** Top of the panel: close, or back and forward while there is a way (left), the title of what is open, big and edit (right). Sized like the list's header. */
export function SheetHeader({ className }: { className?: string }) {
  const { doc, selection, history, select, compact } = useApp()
  const ahead = useUi((u) => u.ahead)
  const { back, forward, open } = useUi.getState()
  // the title follows while the name is typed
  useDocVersion(doc, { throttleMs: 200 })
  const one = editedId(selection)
  const editing = useEditing(one), mirrors = usePageIs(one)
  // an event in the panel is always open for editing
  const editable = !!one && (selection.kind === 'things' || mirrors) && !getThing(doc, one)?.get('deletedAt')
  const entry = (s: Selection): Entry => ({ icon: <EntryIcon s={s} />, title: selectionTitle(doc, s) })
  const earlier = history.slice(0, -1).map(entry).reverse(), later = ahead.map(entry)
  const close = () => (compact ? closeSheet() : select({ kind: 'none' }))
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2', className)}>
      <TopFade className="-z-1 h-full" />
      <StepButtons
        back={earlier}
        ahead={later}
        first={
          <GlassButton className={roundButton} title={tr('sheetNav.close-esc')} aria-label={tr('common.close')} onClick={close}>
            <X className="size-5" />
          </GlassButton>
        }
        onBack={(n) => back(history.length - 1 - n)}
        onForward={(n) => forward(n - 1)}
        onClose={close}
        className="[--ctl:2.75rem]"
      />
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{selectionTitle(doc, selection)}</span>
      <span className="flex gap-2 justify-self-end">
        {/* a connection is only ever edited */}
        {selection.kind === 'pair' && (
          <GlassButton on className={wordButton} onClick={() => (history.length > 1 ? back() : close())}>
            {tr('common.done')}
          </GlassButton>
        )}
        {editable && (
          <GlassButton on={editing} className={wordButton} onClick={() => (editing ? stopEditing(one) : startEditing(one, false))}>
            {editing ? tr('common.done') : tr('common.edit')}
          </GlassButton>
        )}
        {!compact && !mirrors && isPage(selection) && (
          <GlassButton className={roundButton} title={tr('common.open-large')} aria-label={tr('common.open-large')} onClick={() => open(selection, 'page')}>
            <Expand className="size-4.5" />
          </GlassButton>
        )}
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
