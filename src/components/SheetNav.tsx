import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { CalendarDays, ChevronLeft, ChevronRight, CircleHelp, Image, Languages, Lightbulb, MapPin, MapPinned, Plus, Users, X, CircleCheck } from '@/components/icons'
import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { create } from 'zustand'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp, type Selection } from '@/context'
import { editedId, startEditing, stopEditing, useEditing, usePageIs } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { helpOf } from '@/help'
import { FONT_FAMILY, textWidth } from '@/lib/textWidth'
import { closeDialogs, useDialogs, useOnlyPicture } from '@/lib/topLayer'
import { cn } from '@/lib/utils'
import { facetLabel } from '@/model/address'
import { areaText } from '@/model/area'
import { docTitle } from '@/model/documents'
import { tokenLabel } from '@/model/filter'
import { languageLabel } from '@/model/languages'
import { beginning } from '@/model/longText'
import { firstLines, readable } from '@/model/markdown'
import { isDocument, isPicture, isVideo, type Media } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { textNow, useMediaTexts } from '@/model/mediaText'
import { displayName, getThing, kindOf } from '@/model/ops'
import { placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { albumsBefore, beside, isPage, photoPageOf, stepOf, useUi, type Step } from '@/state/ui'
import { calendarTitle } from './calendarPlace'
import { isWords } from './doc/GridRow'
import { byline, faceLine, faceOf } from './EntryFace'
import { entryOf } from './everything'
import { lifeTitle } from './LifePage'
import { RowLine } from './ListRow'
import { SelectionMark } from './PlaceParts'
import { FirstViewItems, MAIN_VIEWS, roundButton } from './MainViewSwitch'
import { noCallout } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { TopFade } from './TopFade'
import { WindowDots } from './WindowDots'

const photoTitle = (m: Media | undefined) => (!m ? tr('common.photo') : m.props.title || (isPicture(m) ? tr('common.photo') : isVideo(m) ? tr('common.video') : docTitle(m)))

/** The name of what the sheet or a page shows: in its header and in the lists of the back and forward buttons. */
export function selectionTitle(doc: Y.Doc, s: Selection): string {
  switch (s.kind) {
    case 'none':
      return ''
    case 'photo':
      return photoTitle(mediaOf(s.id))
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

/** What stands for it in the lists of steps if it is nothing with a line of its own in the address book. */
function SelectionIcon({ s }: { s: Selection }) {
  const { doc } = useApp()
  if (s.kind === 'life') return <ThingAvatar thing={getThing(doc, s.id)} size={38} />
  if (s.kind === 'pair') return <BothAvatars a={s.a} b={s.b} />
  if (s.kind === 'orgCategory') return <SelectionMark id={s.id} />
  return <RoundIcon icon={s.kind === 'event' ? CalendarDays : s.kind === 'photo' ? Image : s.kind === 'adr' || s.kind === 'area' ? MapPin : s.kind === 'places' ? MapPinned : s.kind === 'lang' ? Languages : s.kind === 'topic' ? Lightbulb : s.kind === 'task' ? CircleCheck : s.kind === 'help' ? CircleHelp : Users} />
}
/** The two of a connection in the room of one picture. The gap between them is cut out of the first, so it shows whatever they stand on. */
function BothAvatars({ a, b }: { a: string; b: string }) {
  const { doc } = useApp()
  return (
    <span className="relative size-[38px] shrink-0">
      <span className="absolute top-0 left-0 flex mask-[radial-gradient(circle_at_26px_26px,transparent_13.5px,black_14px)]"><ThingAvatar thing={getThing(doc, a)} size={24} /></span>
      <span className="absolute right-0 bottom-0 flex"><ThingAvatar thing={getThing(doc, b)} size={24} /></span>
    </span>
  )
}
const RoundIcon = ({ icon: Icon }: { icon: typeof Users }) => (
  <span className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
    <Icon className="size-5" />
  </span>
)

/**
 * A step in the lists of back and forward: what was open looks as in a line of the address book (EntryFace), with one line of its
 * words if it is a text; a view has its name and, if it was narrowed down, to what.
 */
function StepFace({ s, title }: { s: Step; title: string }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 500 })
  useMediaVersion()
  useMediaTexts()
  const open = openAt(s), id = open && (open.kind === 'things' ? (open.ids.length === 1 ? open.ids[0] : '') : ['place', 'event', 'topic', 'task', 'photo'].includes(open.kind) && 'id' in open ? open.id : '')
  const e = id ? entryOf(doc, id) : undefined, face = e && faceOf(doc, e), m = e && mediaOf(e.id)
  const words = face && m && isWords(m) ? readable(firstLines(beginning(textNow(m.id)?.parts ?? [], 2000), face.title).split('\n')[0]) : ''
  const sub = e && face ? faceLine(e, face) || face.what : open ? (open.kind === 'things' ? open.ids.map((x) => displayName(getThing(doc, x))).join(', ') : open.kind === 'pair' ? tr('common.connection') : '') : viewLine(doc, s, title)
  return (
    <>
      {face?.icon ?? (open ? <SelectionIcon s={open} /> : <RoundIcon icon={viewOf(s).icon} />)}
      <span className="min-w-0 flex-1">
        {/* of two names the second would be cut off */}
        <span className={cn('block', open?.kind === 'pair' ? 'wrap-anywhere' : 'truncate')}>{face?.title || title}</span>
        {words && <span className="block truncate text-sm">{words}</span>}
        {sub && <RowLine>{sub}</RowLine>}
      </span>
    </>
  )
}

const LONG_PRESS_MS = 450

type Entry = { step: Step; title: string }

/** A button with a menu that a long press (finger or mouse) or a right click opens; what a tap does says `onTap`. */
function usePressMenu(onTap: (open: boolean, setOpen: (open: boolean) => void) => void) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  const menu: ComponentProps<typeof DropdownMenu> = {
    open,
    onOpenChange: (o, d) => {
      // the button itself does not toggle it: onTap says what a tap does
      if (d.reason !== 'trigger-press') setOpen(o)
    },
  }
  const button: ComponentProps<typeof DropdownMenuTrigger> = {
    onPointerDown: (e) => {
      if (e.button !== 0) return
      longPressed.current = false
      stop()
      timer.current = setTimeout(() => {
        longPressed.current = true
        navigator.vibrate?.(10)
        setOpen(true)
      }, LONG_PRESS_MS)
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => {
      e.preventDefault()
      stop()
      setOpen(true)
    },
    onClick: () => {
      // letting go after a long press
      if (longPressed.current) return void (longPressed.current = false)
      onTap(open, setOpen)
    },
  }
  return { menu, button }
}

/**
 * Back or forward, like in Safari: a tap goes one step (animated), a long press (finger or mouse)
 * or a right click lists every step in that direction, nearest first, to jump to. `room`: how wide the
 * name of where it leads is, 0 for none, set as `look` says.
 */
function StepButton({ dir, entries, onGo, room = 0, look = 0 }: { dir: 'back' | 'forward'; entries: Entry[]; onGo: (steps: number) => void; room?: number; look?: number }) {
  const { menu, button } = usePressMenu((open, setOpen) => (open ? setOpen(false) : onGo(1)))
  const next = entries[0], back = dir === 'back', word = back ? tr('sheetNav.back-to') : tr('sheetNav.forward-to')
  const label = next ? `${word} ${next.title}` : back ? tr('common.back') : tr('sheetNav.forward')
  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger
        render={<GlassButton />}
        className={cn('h-(--ctl) min-w-(--ctl) disabled:[&>svg]:opacity-35', next && room > 0 && 'pl-2', noCallout)}
        disabled={!next}
        title={label}
        aria-label={label}
        {...button}
      >
        {back ? <ChevronLeft className="size-6 shrink-0" /> : <ChevronRight className="size-6 shrink-0" />}
        {next && room > 0 && (
          <span className={cn('truncate pr-4 pl-0.5 font-medium', LABEL_LOOKS[look].className)} style={{ maxWidth: room + LABEL_PAD }}>
            {next.title}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <MenuGroup>
          <StepItems word={word} entries={entries} onGo={onGo} />
        </MenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Every step in one direction, nearest first. */
const StepItems = ({ word, entries, onGo }: { word: string; entries: Entry[]; onGo: (steps: number) => void }) => (
  <>
    <MenuLabel>{word}</MenuLabel>
    {entries.map((e, i) => (
      <MenuItem key={i} className="gap-3" onClick={() => onGo(i + 1)}>
        <StepFace s={e.step} title={e.title} />
      </MenuItem>
    ))}
  </>
)

/** Phone: on to something else, be it another view or a step forward. Always there, a tap opens it and a long press too. */
function OnwardMenu({ entries, onGo }: { entries: Entry[]; onGo: (steps: number) => void }) {
  const { menu, button } = usePressMenu((open, setOpen) => setOpen(!open))
  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger {...button} render={<GlassButton />} className={cn('h-(--ctl)', noCallout)} style={{ width: ONWARD_WIDTH }} title={tr('views.switch-or-forward')} aria-label={tr('views.switch-or-forward')}>
        {/* the signs have a lot of air around them: set as close as two letters, and seen in the middle */}
        <ChevronRight className="-mr-2.5 -ml-1 size-6 shrink-0" />
        <Plus className="size-5.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <FirstViewItems />
        {entries.length > 0 && (
          <>
            <MenuSeparator />
            <MenuGroup>
              <StepItems word={tr('sheetNav.forward-to')} entries={entries} onGo={onGo} />
            </MenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** What the back button has besides the name, and of that the padding of the name (pl-0.5 pr-4), in px. */
const BESIDE_LABEL = 50, LABEL_PAD = 18
/** A name is never wider than this, in px. */
const LABEL_MOST = 180
/**
 * How the name is set, the first that fits is taken: smaller and tighter before it is left out, for it is never cut off.
 * Geist has no narrow letters to switch to (only `wght`), so the space between them gives way, in em.
 */
const LABEL_LOOKS = [
  { px: 16, gap: 0, className: 'text-base' },
  { px: 16, gap: -0.02, className: 'text-base tracking-[-0.02em]' },
  { px: 14, gap: -0.02, className: 'text-sm tracking-[-0.02em]' },
  { px: 14, gap: -0.035, className: 'text-sm tracking-[-0.035em]' },
]
/** How wide the name is in the largest look that fits into `free` px, and which one that is; 0: in none. */
function fitLabel(title: string, free: number) {
  const most = Math.min(free, LABEL_MOST)
  for (const [look, { px, gap }] of LABEL_LOOKS.entries()) {
    const width = Math.ceil(textWidth(title, `500 ${px}px ${FONT_FAMILY}`) + [...title].length * gap * px) + 1
    if (title && width <= most) return { room: width, look }
  }
  return { room: 0, look: 0 }
}
/** Desktop: back and forward side by side, without a name, in px. */
export const STEPS_WIDTH = 104

/** Phone: how wide the button of the menu beside it is, in px. */
const ONWARD_WIDTH = 56

/** How wide something would like to be: its words may be cut off right now, or wrapped (`data-wants` says how wide they are in one line). */
const wants = (el: HTMLElement) => (Number(el.dataset.wants) || el.offsetWidth) + Math.max(0, ...[...(el.matches('.truncate') ? [el] : []), ...el.querySelectorAll<HTMLElement>('.truncate, input')].map((x) => x.scrollWidth - x.clientWidth))

type Place = {
  level: number
  /** in the corner of a floating card instead of the screen's */
  card: boolean
  gone: boolean
  /** how wide the name of where back leads is, 0 for none, and how it is set (LABEL_LOOKS) */
  room: number
  look: number
  back?: () => void
}
/** Where the floating buttons may stand now, and what those places need to know of them: what back leads to, and how wide the button beside it is, in px. */
const usePlaces = create<{ all: Record<string, Place>; title: string; beside: number }>(() => ({ all: {}, title: '', beside: 0 }))

/**
 * The room for back and forward at the left of a bar (its first child). They are not in it: there is one pair for
 * everything that is seen, over all of it (StepsBar). It stands where the place with the highest `level` is, and back says
 * where it leads when the others in that bar leave room for that: they come first.
 * `onBack`: on an open photo or file, which has more to do on one step back. `gone`: nothing is to be over it now. `off`: room, but not for now.
 */
export function StepsPlace({ level, card = false, gone = false, off = false, onBack, className }: { level: number; card?: boolean; gone?: boolean; off?: boolean; onBack?: () => void; className?: string }) {
  const box = useRef<HTMLSpanElement>(null), id = useId(), back = useRef(onBack)
  const title = usePlaces((p) => p.title), beside = usePlaces((p) => p.beside)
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
      const { room, look } = fitLabel(title, rest - BESIDE_LABEL - (beside && beside + 8))
      const { all } = usePlaces.getState(), was = all[id]
      if (was && was.level === level && was.card === card && was.gone === gone && was.room === room && was.look === look && !!was.back === own) return
      usePlaces.setState({ all: { ...all, [id]: { level, card, gone, room, look, back: own ? () => back.current?.() : undefined } } })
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

const viewOf = (s: Step) => MAIN_VIEWS.find((x) => x.key === s.view) ?? MAIN_VIEWS[0]
/** What a view was narrowed down to. */
const narrowedTo = (doc: Y.Doc, s: Step) => (s.trash ? tr('search.trash') : [...s.filter.tokens.map((t) => tokenLabel(doc, t)), s.filter.query.trim()].filter(Boolean).join(', '))

/** What a step is called: after what was opened last in it, else its view; photos that are narrowed down after what they are narrowed down to. */
function stepTitle(doc: Y.Doc, s: Step): string {
  const open = openAt(s)
  if (open) return selectionTitle(doc, open)
  if (s.view === 'photos') {
    const shown = photoPageOf(s)
    return (shown === 'all' && narrowedTo(doc, s)) || PHOTO_PAGES[shown]
  }
  return s.view === 'events' && s.calendar ? calendarTitle(s.calendar) : viewOf(s).title
}
/** Below that, for a view: which one it is if its name does not say it, and what it was narrowed down to. */
function viewLine(doc: Y.Doc, s: Step, title: string): string {
  const to = s.narrowed || s.trash ? narrowedTo(doc, s) : ''
  return byline(...[viewOf(s).title, to].filter((x) => x !== title))
}

/**
 * Back and forward, one pair for everything that is seen, with one list of all steps. Like the search it
 * floats over everything (lib/topLayer.tsx), always at the top left; whatever is there leaves room for it (StepsPlace).
 * Back is pale when there is nowhere to go, forward is only there when there is.
 * Phone: instead of forward there is always a menu with the views and the steps forward (OnwardMenu). A dialog fills the screen and has its own way out at that spot, so they are away meanwhile.
 */
export function StepsBar() {
  const { doc, compact } = useApp()
  const ui = useUi(), here = stepOf(ui), { page, past, future } = ui
  const { goBack, goForward } = useUi.getState()
  const place = usePlaces((p) => Object.values(p.all).reduce<Place | undefined>((top, x) => (top && top.level > x.level ? top : x), undefined))
  const bare = useOnlyPicture((s) => s.on), dialog = useDialogs((s) => s.n > 0)
  const entry = (s: Step): Entry => ({ step: s, title: stepTitle(doc, s) })
  const albums = albumsBefore(here, past)
  // a page without a way to it (kept from an older version): back to its view
  const under = !past.length && (here.photo || (page && compact)) ? [entry({ ...here, panel: [], photo: '', page: here.photo ? page : null })] : []
  const back = [...(albums ? [entry(albums)] : []), ...past.map(entry).reverse(), ...under], ahead = future.map(entry)
  const title = back[0]?.title ?? '', more = ahead.length > 0
  const beside = compact ? ONWARD_WIDTH : more ? STEPS_WIDTH / 2 - 4 : 0
  useLayoutEffect(() => usePlaces.setState({ title, beside }), [title, beside])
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
  const onward = (n: number) => going(() => goForward(n - 1))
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
      <StepButton dir="back" entries={back} onGo={(n) => going(() => (n > 1 ? goBack(past.length - n + (albums ? 1 : 0)) : place?.back ? place.back() : goBack()))} room={place?.room} look={place?.look} />
      {compact ? <OnwardMenu entries={ahead} onGo={onward} /> : more && <StepButton dir="forward" entries={ahead} onGo={onward} />}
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

/** Two names in the header of the panel: one line if they are short, else smaller in up to three, which are as high as the buttons beside them. */
function PairTitle({ title, className }: { title: string; className: string }) {
  const width = Math.ceil(textWidth(title, `600 18px ${FONT_FAMILY}`)) + 9
  return <span data-wants={width} className={cn('min-w-0 px-1 font-semibold', width < 150 ? 'truncate text-lg' : cn('line-clamp-3 text-balance wrap-anywhere', width < 300 ? 'text-sm leading-tight' : 'text-xs leading-tight'), className)}>{title}</span>
}

/** Top of the panel: close, the title of what is open, big and edit (right). Sized like the list's header. Phone: pulled all the way up, the way back floats at the left of it; it is swiped away. */
export function SheetHeader({ className, under = false }: { className?: string; /** a photo lies over it (phone) */ under?: boolean }) {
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
        <StepsPlace level={under ? 1.5 : 3} off={sheetSnap !== 'full'} className="[--ctl:2.75rem]" />
      ) : (
        <>
          {left && <StepsPlace level={1} card className="[--ctl:2.75rem]" />}
          <WindowDots onClose={() => closeSheet()} onExpand={!mirrors && isPage(selection) ? swap : undefined} />
        </>
      )}
      {selection.kind === 'pair' ? <PairTitle title={selectionTitle(doc, selection)} className={left ? 'flex-1' : 'text-center'} /> : <span className={cn('min-w-0 truncate px-1 text-lg font-semibold', left ? 'flex-1' : 'text-center')}>{selectionTitle(doc, selection)}</span>}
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

