import { ChevronDown, ChevronRight, CircleCheck, Circle, Mail, MessageCircle, Phone, SquareArrowOutUpRight, UserPlus } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { useApp, type ActionsTarget } from '@/context'
import { createThing, displayName, getThing, kindOf, personSubInfo, propsOf, propValue } from '@/model/ops'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { ThingAvatar } from './ThingAvatar'

// ---------------------------------------------------------------- long press

const HOLD_MS = 450
const SLOP = 8 // px the finger may move before it counts as scrolling or dragging

type PointLike = { clientX: number; clientY: number; button?: number; pointerType?: string }

/**
 * Long press (touch, pen or held mouse) and right click / the system's context menu, framework-free
 * so the map's markers can use it too. `onLong` gets the point where it was pressed and the element.
 */
export function longPress(onLong: (x: number, y: number, el: Element | null) => void) {
  let timer = 0, sx = 0, sy = 0, fired = false
  let el: Element | null = null
  const cancel = () => {
    clearTimeout(timer)
    timer = 0
  }
  const fire = (x: number, y: number) => {
    cancel()
    fired = true
    navigator.vibrate?.(8)
    onLong(x, y, el)
  }
  return {
    down(e: PointLike, target: Element | null) {
      fired = false
      cancel()
      if ((e.button ?? 0) !== 0) return
      sx = e.clientX
      sy = e.clientY
      el = target
      timer = window.setTimeout(() => fire(sx, sy), HOLD_MS)
    },
    move(e: PointLike) {
      if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) cancel()
    },
    cancel,
    /** right click, or the system's long-press menu (Android): ours instead */
    contextMenu(e: PointLike & { preventDefault: () => void }, target: Element | null) {
      e.preventDefault()
      if (fired) return
      el = target
      fire(e.clientX, e.clientY)
    },
    /** true (once) when the click that ends a long press should do nothing */
    takeFired() {
      const f = fired
      fired = false
      return f
    },
  }
}

/** React handlers for a row: a long press opens the menu for `ids`, the click after it is swallowed. */
export function useLongPress(ids: string[] | (() => string[])) {
  const { openActions } = useApp()
  const idsRef = useRef(ids)
  idsRef.current = ids
  const lp = useMemo(
    () =>
      longPress((x, y, el) => {
        const r = el?.getBoundingClientRect()
        const list = typeof idsRef.current === 'function' ? idsRef.current() : idsRef.current
        openActions({ ids: list, x, y, rect: r && { left: r.left, top: r.top, width: r.width, height: r.height } })
      }),
    [openActions],
  )
  return {
    onPointerDown: (e: React.PointerEvent) => lp.down(e, e.currentTarget),
    onPointerMove: (e: React.PointerEvent) => lp.move(e),
    onPointerUp: lp.cancel,
    onPointerCancel: lp.cancel,
    onPointerLeave: lp.cancel,
    onContextMenu: (e: React.MouseEvent) => lp.contextMenu(e, e.currentTarget),
    onClickCapture: (e: React.MouseEvent) => {
      if (!lp.takeFired()) return
      e.preventDefault()
      e.stopPropagation()
    },
  }
}

/** Keeps iOS from selecting text or showing its own callout while a row is held. */
export const noCallout = 'select-none [-webkit-touch-callout:none]'

// ---------------------------------------------------------------- the menu

const telHref = (v: string, scheme: 'tel' | 'sms') => `${scheme}:${v.replace(/[^\d+]/g, '')}`

type Entry = { label: string; value: string; href: string }

function entriesOf(id: string, key: 'tel' | 'email', doc: ReturnType<typeof useApp>['doc'], scheme: 'tel' | 'sms' | 'mailto'): Entry[] {
  return propsOf(getThing(doc, id), key)
    .map(([, p]) => ({ label: String(p.get('label') ?? ''), value: propValue(p).trim() }))
    .filter((e) => e.value)
    .map((e) => ({ ...e, href: scheme === 'mailto' ? `mailto:${e.value}` : telHref(e.value, scheme) }))
}

const itemClass = 'flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-[15px] active:bg-black/5 hover:bg-black/5'

/**
 * One way to reach someone (call, message, mail). One number: a plain link. Several: the row opens
 * in place and lists them with their labels, like the menu in Apple's Contacts.
 */
function ReachItem({ icon: Icon, title, entries, onDone }: { icon: typeof Phone; title: string; entries: Entry[]; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  if (!entries.length) return null
  if (entries.length === 1)
    return (
      <a className={itemClass} href={entries[0].href} onClick={onDone}>
        <Icon className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{entries[0].value}</span>
        </span>
      </a>
    )
  return (
    <div className={cn(open && 'bg-black/[0.03]')}>
      <button className={itemClass} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon className="size-5 shrink-0 text-muted-foreground" />
        <span className={cn('flex-1', open && 'font-semibold')}>{title}</span>
        {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
      </button>
      {open &&
        entries.map((e, i) => (
          <a key={i} className={cn(itemClass, 'pl-12')} href={e.href} onClick={onDone}>
            <span className="min-w-0 flex-1">
              <span className="block">{e.label || title}</span>
              <span className="block truncate text-sm text-muted-foreground">{e.value}</span>
            </span>
          </a>
        ))}
    </div>
  )
}

const Sep = () => <div className="h-1.5 bg-black/5" />

/**
 * The long-press menu (Apple style): the row lifts above a dimmed background and a menu opens
 * below it – choose, message, call, mail, open. For a map pin with several people: choose them.
 */
export function ActionsMenu({ target, onClose }: { target: ActionsTarget | null; onClose: () => void }) {
  if (!target) return null
  // keyed: a new target starts closed and is measured again
  return createPortal(<Menu key={`${target.ids.join(',')}|${target.x}|${target.y}`} target={target} onClose={onClose} />, document.body)
}

function Menu({ target, onClose }: { target: ActionsTarget; onClose: () => void }) {
  const { doc, picked, togglePick, clickThing, compact } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const armed = useRef(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const ids = target.ids.filter((id) => getThing(doc, id))
  const single = ids.length === 1 ? ids[0] : null
  const t = single ? getThing(doc, single) : undefined
  const allPicked = ids.length > 0 && ids.every((id) => picked.includes(id))
  const previewW = Math.min(target.rect?.width ?? 320, (compact ? window.innerWidth : 420) - 24)

  // place the stack (preview + menu) where the row was, moved up as far as needed to fit
  useLayoutEffect(() => {
    const el = ref.current!
    const place = () => {
      const vw = window.innerWidth, vh = window.innerHeight
      const w = el.offsetWidth, h = el.offsetHeight
      const want = target.rect ? { left: target.rect.left, top: target.rect.top } : { left: target.x - w / 2, top: target.y - 36 }
      setPos({
        left: Math.max(12, Math.min(want.left, vw - w - 12)),
        top: Math.max(12, Math.min(want.top, vh - h - 16)),
      })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  }, [target])

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!ids.length) return null
  const tel = single ? entriesOf(single, 'tel', doc, 'tel') : []
  const sms = single && kindOf(t) === KIND.person ? entriesOf(single, 'tel', doc, 'sms') : []
  const mail = single ? entriesOf(single, 'email', doc, 'mailto') : []
  const sub = single ? (kindOf(t) === KIND.org ? 'Organisation' : personSubInfo(doc, single, t)) : ids.map((id) => displayName(getThing(doc, id))).join(', ')

  return (
    <div
      className="fixed inset-0 z-[60] animate-in bg-black/25 backdrop-blur-[3px] duration-150 fade-in-0"
      onPointerDown={(e) => {
        armed.current = true
        if (e.target === e.currentTarget) onClose()
      }}
      // the finger that opened the menu is still down: its click must not hit the lifted row
      onClickCapture={(e) => {
        if (armed.current) return
        e.preventDefault()
        e.stopPropagation()
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={ref}
        role="menu"
        aria-label={single ? displayName(t) : `${ids.length} Personen`}
        className={cn('absolute flex max-h-[calc(100svh-1.5rem)] flex-col items-start gap-2', !pos && 'invisible')}
        style={pos ?? { left: 0, top: 0 }}
      >
        {/* the lifted row */}
        <button
          className="flex shrink-0 animate-in items-center gap-3 rounded-2xl bg-background px-3 py-2.5 text-left shadow-xl duration-200 zoom-in-[0.97]"
          style={{ width: previewW }}
          onClick={() => {
            onClose()
            if (single) clickThing(single, false)
          }}
        >
          {single ? (
            <ThingAvatar thing={t} size={44} />
          ) : (
            <span className="flex shrink-0 -space-x-3">
              {ids.slice(0, 3).map((id) => (
                <ThingAvatar key={id} thing={getThing(doc, id)} size={40} className="ring-2 ring-background" />
              ))}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-semibold">{single ? displayName(t) : `${ids.length} Personen`}</span>
            {sub && <span className="block truncate text-sm text-muted-foreground">{sub}</span>}
          </span>
        </button>

        <div className="w-64 min-h-0 animate-in overflow-y-auto overscroll-contain rounded-2xl bg-background/95 shadow-xl ring-1 ring-black/5 backdrop-blur-xl duration-200 fade-in-0 slide-in-from-top-2">
          <button
            className={itemClass}
            onClick={() => {
              togglePick(ids, !allPicked)
              onClose()
            }}
          >
            {allPicked ? <Circle className="size-5 shrink-0 text-muted-foreground" /> : <CircleCheck className="size-5 shrink-0 text-blue-600" />}
            <span className="flex-1">{allPicked ? (single ? 'Abwählen' : 'Alle abwählen') : single ? 'Auswählen' : `Alle ${ids.length} auswählen`}</span>
          </button>
          {single ? (
            <>
              {(sms.length > 0 || tel.length > 0 || mail.length > 0) && <Sep />}
              <ReachItem icon={MessageCircle} title="Nachricht" entries={sms} onDone={onClose} />
              <ReachItem icon={Phone} title="Anrufen" entries={tel} onDone={onClose} />
              <ReachItem icon={Mail} title="E-Mail" entries={mail} onDone={onClose} />
              <Sep />
              <button
                className={itemClass}
                onClick={() => {
                  onClose()
                  clickThing(single, false)
                }}
              >
                <SquareArrowOutUpRight className="size-5 shrink-0 text-muted-foreground" />
                <span className="flex-1">Öffnen</span>
              </button>
            </>
          ) : (
            <>
              <Sep />
              {/* each one on its own: tap to choose or unchoose, the menu stays open */}
              {ids.map((id) => {
                const on = picked.includes(id)
                return (
                  <button key={id} className={itemClass} onClick={() => togglePick([id])}>
                    <ThingAvatar thing={getThing(doc, id)} size={28} />
                    <span className="min-w-0 flex-1 truncate">{displayName(getThing(doc, id))}</span>
                    {on ? <CircleCheck className="size-5 shrink-0 fill-blue-600 text-white" /> : <Circle className="size-5 shrink-0 text-muted-foreground/60" />}
                  </button>
                )
              })}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- bottom corners

/**
 * Always at the bottom, whatever is shown (list, graph, map): left the chosen people (only when
 * someone is chosen; tap: connect or merge them), right a new person. Organisations are not
 * created here but from a person (Experience).
 */
export function BottomBar() {
  const { doc, user, picked, compact, listOpen, setView, select } = useApp()
  const overList = compact && listOpen
  const create = () => {
    const id = createThing(doc, user, KIND.person)
    setView('all')
    select({ kind: 'things', ids: [id] })
  }
  // on the phone both do not fit next to each other with text: the new-person button becomes round
  const roundNew = compact && picked.length > 0
  return (
    <div
      className={cn(
        'pointer-events-none absolute right-(--edge-r) bottom-(--edge-b) flex items-end justify-between gap-2 [&>*]:pointer-events-auto',
        // graph and map have their zoom buttons bottom left
        overList ? 'left-(--edge-l) z-25' : 'left-[calc(var(--edge-l)+3.25rem)] z-10',
      )}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {picked.length > 0 ? (
        <button
          className="flex h-12 min-w-0 animate-in items-center gap-2 rounded-full bg-blue-600 pr-4 pl-1.5 text-base font-medium text-white shadow-lg duration-200 fade-in-0 zoom-in-90 hover:bg-blue-700"
          title="Ausgewählte verbinden oder zusammenführen"
          onClick={() => select({ kind: 'things', ids: picked })}
        >
          <span className="flex shrink-0 -space-x-3">
            {picked.slice(0, 3).map((id) => (
              <ThingAvatar key={id} thing={getThing(doc, id)} size={36} className="ring-2 ring-blue-600" />
            ))}
          </span>
          <span className="truncate whitespace-nowrap">{picked.length} ausgewählt</span>
        </button>
      ) : (
        <span />
      )}
      {roundNew ? (
        <Button className="size-12 shrink-0 rounded-full shadow-lg" title="Neue Person" onClick={create}>
          <UserPlus className="size-5" />
        </Button>
      ) : (
        <Button className="h-12 shrink-0 rounded-full px-5 text-base shadow-lg" onClick={create}>
          <UserPlus className="size-5" /> Neue Person
        </Button>
      )}
    </div>
  )
}
