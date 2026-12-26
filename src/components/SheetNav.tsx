import { tr } from '@/i18n'
import { CalendarDays, ChevronLeft, ChevronRight, Image, Languages, Lightbulb, MapPin, MapPinned, Expand, Users, X } from '@/components/icons'
import { useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp, type AppCtx, type Selection } from '@/context'
import { editedId, startEditing, stopEditing, useEditing, usePageIs } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { facetLabel } from '@/model/address'
import { areaText } from '@/model/area'
import { languageLabel } from '@/model/languages'
import { isPicture, isVideo } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { displayName, getThing, kindOf, resolveWho } from '@/model/ops'
import { placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { isPage, pastBelow, useUi, type Step } from '@/state/ui'
import { calendarTitle } from './calendarPlace'
import { SelectionEmoji } from './PlaceParts'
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
      return displayName(getThing(doc, s.id))
    case 'pair':
      return `${displayName(getThing(doc, s.a))} & ${displayName(getThing(doc, s.b))}`
    case 'adr':
      return facetLabel(s.facet, s.parts)
    case 'area':
      return areaText(s.id)
    case 'lang':
      return languageLabel(s.tag, s.custom)
    case 'places':
      return tr('common.places')
  }
}

function EntryIcon({ s }: { s: Selection }) {
  const { doc } = useApp()
  if (s.kind === 'things' && s.ids.length === 1) return <ThingAvatar thing={getThing(doc, s.ids[0])} size={24} />
  if (s.kind === 'place' || s.kind === 'orgCategory') return <SelectionEmoji id={s.id} />
  return <RoundIcon icon={s.kind === 'event' ? CalendarDays : s.kind === 'photo' ? Image : s.kind === 'adr' || s.kind === 'area' ? MapPin : s.kind === 'places' ? MapPinned : s.kind === 'lang' ? Languages : s.kind === 'topic' ? Lightbulb : Users} />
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
 * or a right click lists every step in that direction, nearest first, to jump to.
 */
function StepButton({ dir, entries, onGo, onClose, className }: { dir: 'back' | 'forward'; entries: Entry[]; onGo: (steps: number) => void; onClose?: () => void; className?: string }) {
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
        className={cn('flex shrink-0 items-center justify-center rounded-full transition-colors disabled:text-muted-foreground/40', className, noCallout)}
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

const PHOTO_PAGES = { all: tr('common.photos'), albums: tr('common.albums'), unnamed: tr('common.unnamed') }

/** The way of the big area, through views and pages. `forward`: also when there is nothing to go on to. `onBack`: on an open photo or file, which has more to do on one step back. */
export function MainNav({ className, forward, onBack }: { className?: string; forward?: boolean; onBack?: () => void }) {
  const { doc, compact } = useApp()
  const ui = useUi(), { page } = ui
  // the header under an open photo stays as it was
  const openPhoto = !!onBack && ui.openPhoto, past = onBack ? ui.past : pastBelow(ui), future = !onBack && ui.openPhoto ? [] : ui.future
  const { goBack, goForward } = useUi.getState()
  const entry = ({ view, page: under, photoPage, calendar, photo }: Step): Entry => {
    const v = MAIN_VIEWS.find((x) => x.key === view) ?? MAIN_VIEWS[0]
    const page: Selection | null = photo ? { kind: 'photo', id: photo } : under
    return page ? { icon: <EntryIcon s={page} />, title: selectionTitle(doc, page) } : { icon: <RoundIcon icon={v.icon} />, title: view === 'photos' ? PHOTO_PAGES[photoPage] : view === 'events' && calendar ? calendarTitle(calendar) : v.title }
  }
  // a page without a way to it (kept from an older version): back to its view
  const under = !past.length && (openPhoto || (page && compact)) ? [entry({ view: useUi.getState().mainView, page: openPhoto ? page : null, photoPage: useUi.getState().photoPage } as Step)] : []
  const back = [...past.map(entry).reverse(), ...under], ahead = future.map(entry)
  if (!forward && !back.length && !ahead.length) return null
  return (
    <div className={cn('flex shrink-0 items-center rounded-full', className)}>
      <StepButton dir="back" entries={back} onGo={(n) => (n === 1 && onBack ? onBack() : goBack(past.length - n))} className="h-full w-11 hover:bg-foreground/5" />
      {(forward || ahead.length > 0) && <StepButton dir="forward" entries={ahead} onGo={(n) => goForward(n - 1)} className="h-full w-11 hover:bg-foreground/5" />}
    </div>
  )
}

const softButton = 'bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15'
const wordButton = 'h-11 shrink-0 rounded-full px-4 text-base font-medium transition active:scale-95'

/** „Bearbeiten“ of the page in the big area: the panel comes for it. */
export function EditPageButton({ page, className }: { page: Selection | null; className?: string }) {
  const { doc } = useApp()
  const id = page ? editedId(page) : ''
  const open = useUi((u) => !!id && u.history.some((s) => editedId(s) === id))
  if (!id || open || getThing(doc, id)?.get('deletedAt')) return null
  return (
    <button className={cn(wordButton, className ?? softButton)} onClick={() => startEditing(id, true)}>
      {tr('common.edit')}
    </button>
  )
}

/** Phone, on top of a page: the way back, its title, edit. Stays while the page scrolls. */
export function PageHeader({ page, className }: { page: Selection; className?: string }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 200 })
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(2.75rem,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-3', className)}>
      <TopFade className="-z-1 h-full" />
      <MainNav className={cn('h-11 w-fit', softButton, 'hover:bg-black/5 dark:hover:bg-white/10')} />
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{selectionTitle(doc, page)}</span>
      <span className="flex justify-end">
        <EditPageButton page={page} />
      </span>
    </div>
  )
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
  const close = () => {
    // phone: opened from a photo that is still there: back to what is known about it
    const photo = compact && useUi.getState().openPhoto && selection.kind !== 'photo' ? history.findLastIndex((s) => s.kind === 'photo') : -1
    if (photo < 0) select({ kind: 'none' })
    else useUi.getState().set({ history: history.slice(0, photo + 1), ahead: [], dir: -1 })
  }
  return (
    <div className={cn('absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2', className)}>
      <TopFade className="-z-1 h-full" />
      <span className="flex">
        {earlier.length + later.length > 0 ? (
          <span className={cn('flex h-11 items-center rounded-full', softButton, 'hover:bg-black/5 dark:hover:bg-white/10')}>
            {earlier.length > 0 ? (
              <StepButton dir="back" entries={earlier} onGo={(n) => back(history.length - 1 - n)} onClose={close} className="h-full w-11 hover:bg-foreground/5" />
            ) : (
              <button className="flex h-full w-11 items-center justify-center rounded-full hover:bg-foreground/5" title={tr('sheetNav.close-esc')} aria-label={tr('common.close')} onClick={close}>
                <X className="size-5" />
              </button>
            )}
            {later.length > 0 && <StepButton dir="forward" entries={later} onGo={(n) => forward(n - 1)} className="h-full w-11 hover:bg-foreground/5" />}
          </span>
        ) : (
          <button className={cn(roundButton, softButton)} title={tr('sheetNav.close-esc')} aria-label={tr('common.close')} onClick={close}>
            <X className="size-5" />
          </button>
        )}
      </span>
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{selectionTitle(doc, selection)}</span>
      <span className="flex justify-end gap-2">
        {/* a connection is only ever edited */}
        {selection.kind === 'pair' && (
          <button className={cn(wordButton, 'bg-primary text-primary-foreground hover:opacity-90')} onClick={() => (history.length > 1 ? back() : close())}>
            {tr('common.done')}
          </button>
        )}
        {editable && (
          <button className={cn(wordButton, editing ? 'bg-primary text-primary-foreground hover:opacity-90' : softButton)} onClick={() => (editing ? stopEditing(one) : startEditing(one, false))}>
            {editing ? tr('common.done') : tr('common.edit')}
          </button>
        )}
        {!compact && !mirrors && isPage(selection) && (
          <button className={cn(roundButton, softButton)} title={tr('common.open-large')} aria-label={tr('common.open-large')} onClick={() => open(selection, 'page')}>
            <Expand className="size-4.5" />
          </button>
        )}
      </span>
    </div>
  )
}

/** What the big area shows as a page. Desktop: the address book opens at one's own card, and the places stand next to the map. */
export function useShownPage({ doc, user, compact, mainView }: Pick<AppCtx, 'doc' | 'user' | 'compact' | 'mainView'>): Selection | null {
  const page = useUi((u) => u.page), id = resolveWho(doc, user)
  if (compact) return page
  if (page?.kind === 'places') return null
  return page ?? (mainView === 'contacts' && id ? own(id) : null)
}
const owns = new Map<string, Selection>()
/** the same object each time */
function own(id: string): Selection {
  if (!owns.has(id)) owns.set(id, { kind: 'things', ids: [id] })
  return owns.get(id)!
}
