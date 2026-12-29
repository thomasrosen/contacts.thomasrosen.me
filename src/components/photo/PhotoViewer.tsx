import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { animate } from 'motion'
import { AddComment, ArchiveRestore, FaceUnknown, Download, Ellipsis, ExternalLink, Info, Loader, Pencil, RotateCcwSquare, RotateCwSquare, Share, ScanText, SquareDashed, Tag, Trash, User, UserX, Building, Copy, Lightbulb, MapPin, X } from '@/components/icons'
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useAnySrc, useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { circleOf, hasPicture, isDocument, isPicture, isVideo, sameMoment, takenAt, turnOf, type Media } from '@/model/media'
import { downloadUrl, fileUrl, fullSrc, mediaOf, mediaSrc, turnedMedia, turnMedia, unlinkMedia, useMediaVersion } from '@/model/mediaStore'
import { resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { openFaces } from '@/model/faces'
import { dropSpot, isUnnamed } from '@/model/unnamed'
import { useSelection, useUi } from '@/state/ui'
import { DocumentPage } from '../doc/DocumentPage'
import { MainNav } from '../SheetNav'
import { Notice } from '../Notice'
import { holdMenu, noCallout, personMenuBusy, pointOf } from '../PersonActions'
import { bytes, clock, dayWords } from './format'
import { CommentLayer } from '../comments/Comments'
import { newComment } from '../comments/commenting'
import { clearMarks, editSpot, isPersonLink, MarksLayer, markUnnamed, nameLink, setMarks, spotAt, useMarks } from './marks'
import { HereDot, HerePill, useHere } from './Here'
import { FileIcon, fileType } from './MediaView'
import { originOf, revealPhoto, takeOrigin, tileOf, type Origin } from './open'
import { PhotoPanel } from './PhotoPanel'
import { PhotoText, useWords, withFingers } from './PictureText'
import { ProfilePhotoItem } from './ProfilePhotoItem'
import { fromHere, prepareShare, sendWay, useShare } from './share'
import { VideoSlide } from './VideoSlide'
import { usePhotos } from './Photos'
import { PhotoStepsButton } from './Steps'
import { TAG_KINDS, thingTitle } from './things'
import { useDelete } from './useDelete'

/*
 * One photo, big, over whatever view it was opened from: it grows out of where it was small and
 * goes back there. Swipe to page, pinch (fingers or trackpad), double tap or Ctrl + wheel to zoom,
 * scroll or drag to move what is zoomed in, pull down to close.
 * On a phone it is Apple's: swiping up on it moves it to the top, where it fills the width, and what
 * is known about it comes up from below. Both are one page then that scrolls; pulling it down, a tap
 * on the photo or the button brings the whole photo back.
 * Everything that follows the finger is written straight to the elements, React only knows which
 * photo it is.
 */

const GAP = 24
/** from one picture to the next: past the whole window, or its neighbour looks out from under the list and the panel */
const stride = (w: number) => Math.max(w, window.innerWidth) + GAP
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
/** phone, what is known about it is open: how much of the height the photo has */
const HERO = 0.46
/** how far something this fast (px/ms) would still glide: 0.998 a millisecond, like scrolling on iOS */
const GLIDE = 499
/** what floats over the photo on a phone */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Only while a photo is open; also follows the panel when that goes back to another photo. */
export function PhotoViewer() {
  const id = useUi((u) => u.openPhoto)
  const selection = useSelection()
  useMediaVersion()
  const shown = selection.kind === 'photo' ? selection.id : ''
  useEffect(() => {
    if (shown && shown !== useUi.getState().openPhoto && shown !== useUi.getState().aside && mediaOf(shown)) useUi.getState().set({ openPhoto: shown })
  }, [shown])
  const m = id ? mediaOf(id) : undefined
  return !m ? null : isDocument(m) ? <DocumentPage key={id} m={m} /> : <Viewer id={id} />
}

/** Flies a picture from one place to another, over everything in `root`. */
async function fly(root: HTMLElement, src: string, from: Origin, to: Origin) {
  const base = root.getBoundingClientRect()
  const el = document.createElement('div'), img = document.createElement('img')
  el.style.cssText = 'position:absolute;z-index:5;overflow:hidden;border-style:solid;pointer-events:none;box-sizing:border-box'
  img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block'
  img.src = src
  el.append(img)
  root.append(el)
  const key = (o: Origin) => ({ left: `${o.x - base.left}px`, top: `${o.y - base.top}px`, width: `${o.w}px`, height: `${o.h}px`, borderRadius: `${o.radius}px`, borderWidth: `${o.border ?? 0}px`, borderColor: o.color ?? from.color ?? to.color ?? 'white', transform: `rotate(${o.rotate}deg)` })
  await el.animate([key(from), key(to)], { duration: calm() ? 1 : 420, easing: EASE, fill: 'both' }).finished.catch(() => {})
  return el
}
const frames = (n: number) => new Promise<void>((done) => {
  const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done())
  step(n)
})
const rectOf = (el: HTMLElement): Origin => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height, rotate: 0, radius: 0 }
}

type Pose = { /** paging */ off: number; x: number; y: number; s: number; /** being pulled away: 0…1 */ gone: number }
const REST: Pose = { off: 0, x: 0, y: 0, s: 1, gone: 0 }
/** Safari's own events for a pinch on a trackpad; every other browser sends a wheel with Ctrl. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }

function Viewer({ id }: { id: string }) {
  const { doc, user, compact, selection, history, select } = useApp()
  const { list: photos, stacks } = usePhotos()
  const own = useUi((u) => u.photoList)
  const list = useMemo(() => {
    const ids = own ?? photos.map((m) => m.id)
    if (ids.includes(id)) return ids
    // another one of a stack stands where the one on top does
    const top = own ? undefined : [...stacks].find(([, s]) => s.includes(id))?.[0]
    return top ? ids.map((x) => (x === top ? id : x)) : [id]
  }, [own, photos, stacks, id])
  const idx = list.indexOf(id)
  const m = mediaOf(id)!
  // phone: stays open below what is opened from it
  const info = compact ? history.some((s) => s.kind === 'photo') : selection.kind === 'photo'
  const { edit, adding } = useMarks()
  /** phone: what is known about it is up. While a spot is moved the whole photo is needed. */
  const open = compact && info && !edit

  const root = useRef<HTMLDivElement>(null), ground = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), notch = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [phase, setPhase] = useState<'coming' | 'here' | 'leaving'>('coming')
  /** phone: only the picture, nothing over it */
  const [bare, setBare] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  /** phone: what is known about it is being pulled up */
  const [rising, setRising] = useState(false)

  // the same for everything that is not drawn by React
  const room = useRef({ ...size, compact })
  useLayoutEffect(() => {
    room.current = { ...size, compact }
  })
  useLayoutEffect(() => {
    const el = stage.current!
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ---- moving

  const pose = useRef<Pose>({ ...REST })
  const running = useRef<{ stop: () => void } | null>(null)
  const frame = () => track.current?.querySelector<HTMLElement>('[data-frame][data-now]') ?? null
  /** phone: 0 the whole photo … 1 what is known about it is up. Follows the finger, on its own, also while the photo is paged. */
  const up = useRef({ at: open ? 1 : 0, to: open ? 1 : 0, scrolled: 0 })
  const lifting = useRef<{ stop: () => void } | null>(null)
  /** Where a picture is when that is up: it fills the room at the top. */
  const lifted = (el: HTMLElement) => {
    const { w, h } = room.current, top = notch.current?.offsetHeight ?? 0, high = h * HERO - top
    const fw = el.offsetWidth || 1, fh = el.offsetHeight || 1
    // a long panorama is not blown up without end; a file without a picture is seen whole
    const s = el.querySelector('img,video') ? Math.min(Math.max(w / fw, high / fh), Math.max(2.4, w / fw)) : Math.min(1, (high * 0.8) / fh)
    // of a high picture rather the upper part: that is where faces are
    const more = Math.max(0, fh * s - high)
    return { s, y: top + high / 2 + more * 0.12 - (el.offsetTop + fh / 2) }
  }
  /** how far a finger on the photo goes for all of it: the photo stays under it */
  const way = () => Math.max(120, (room.current.h * (1 - HERO)) / 2)
  const apply = () => {
    const { off, x, y, s, gone } = pose.current, p = room.current.compact ? up.current.at : 0
    if (track.current) track.current.style.transform = off ? `translate3d(${off}px,0,0)` : ''
    for (const el of track.current?.querySelectorAll<HTMLElement>('[data-frame]') ?? []) {
      const now = el.dataset.now !== undefined, high = p ? lifted(el) : { s: 1, y: 0 }
      const at = { x: now ? x : 0, y: (now ? y : 0) + high.y * p, s: (now ? s : 1) * (1 + (high.s - 1) * p) }
      el.style.transform = at.x || at.y || at.s !== 1 ? `translate3d(${at.x}px,${at.y}px,0) scale(${at.s})` : ''
      // for the marks over the picture (`data-over`)
      if (now) for (const [name, value] of [['--x', `${at.x}px`], ['--y', `${at.y}px`], ['--z', String(at.s)]]) track.current!.style.setProperty(name, value)
    }
    if (ground.current) ground.current.style.opacity = String(1 - gone * 0.85)
    if (sheet.current) {
      sheet.current.style.transform = p === 1 ? '' : `translate3d(0,${(1 - p) * room.current.h * (1 - HERO)}px,0)`
      sheet.current.style.visibility = p ? '' : 'hidden'
    }
    // it was scrolled when it closed: the way back starts there
    const page = scroller.current?.firstElementChild as HTMLElement | null
    if (page) page.style.transform = up.current.scrolled && p ? `translate3d(0,${-up.current.scrolled * p}px,0)` : ''
    for (const el of root.current?.querySelectorAll<HTMLElement>('[data-fades]') ?? []) {
      el.style.opacity = p || gone ? String(Math.max(0, 1 - Math.max(p, gone) * 3.5)) : ''
      el.style.visibility = p > 0.4 ? 'hidden' : ''
    }
  }
  const stop = () => {
    running.current?.stop()
    running.current = null
  }
  /** Up or down to its end, as fast as the finger was (parts per ms). A spring that does not swing over. */
  const lift = (to: 0 | 1, speed = 0) => {
    lifting.current?.stop()
    up.current.to = to
    const box = scroller.current
    if (to) up.current.scrolled = 0
    else if (box?.scrollTop) {
      up.current.scrolled = box.scrollTop
      box.scrollTop = 0
    }
    const done = () => {
      up.current.at = to
      if (!to) {
        up.current.scrolled = 0
        setRising(false)
      }
      apply()
    }
    if (calm() || up.current.at === to) return done()
    lifting.current = animate(up.current.at, to, {
      type: 'spring',
      stiffness: 260,
      damping: 32,
      velocity: speed * 1000,
      restDelta: 0.0005,
      onUpdate: (at) => {
        up.current.at = Math.min(1, Math.max(0, at))
        apply()
      },
      onComplete: done,
    })
  }
  const settle = (to: Partial<Pose>, ms = 0.36) => {
    stop()
    const from = { ...pose.current }, end = { ...from, ...to }
    if ((to.s ?? from.s) !== from.s) setZoomed(end.s > 1.01)
    running.current = animate(0, 1, {
      duration: calm() ? 0 : ms,
      ease: [0.22, 0.8, 0.2, 1],
      onUpdate: (t) => {
        for (const k of ['off', 'x', 'y', 's', 'gone'] as const) pose.current[k] = from[k] + (end[k] - from[k]) * t
        apply()
      },
    })
  }

  const go = (next: string | undefined) => {
    if (!next || next === id) return
    clearMarks()
    const ui = useUi.getState()
    ui.set({ openPhoto: next })
    if (selection.kind === 'photo') ui.replace({ kind: 'photo', id: next })
  }
  // the next one is in the middle now: it starts where it was on the screen and goes on to its place
  const before = useRef(id)
  useLayoutEffect(() => {
    const was = list.indexOf(before.current), step = was < 0 ? 0 : idx - was
    if (before.current === id) return
    before.current = id
    stop()
    pose.current = { ...REST, off: Math.abs(step) === 1 ? pose.current.off + step * stride(size.w) : 0 }
    setZoomed(false)
    apply()
    if (pose.current.off) settle({ off: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // opened or closed, by whatever: a finger, the button, somebody's page on top of it
  useLayoutEffect(() => {
    if (up.current.to === (open ? 1 : 0)) return
    if (open) settle(REST)
    lift(open ? 1 : 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  // who is asked about a spot sees it
  useEffect(() => {
    if (open && adding) scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [open, adding])
  // new elements stand where the others are
  useLayoutEffect(apply)
  useEffect(() => () => lifting.current?.stop(), [])

  // ---- coming and going

  const came = useRef(false)
  useLayoutEffect(() => {
    if (!size.w || came.current) return
    came.current = true
    const from = takeOrigin(id), el = frame(), src = el?.querySelector('img')?.src
    if (!from || !el || !src) return setPhase('here')
    const tile = tileOf(id)
    // with the marks over it
    const slide = el.parentElement!
    slide.style.visibility = 'hidden'
    if (tile) tile.style.visibility = 'hidden'
    void fly(root.current!, src, from, rectOf(el)).then((flying) => {
      slide.style.visibility = ''
      if (tile) tile.style.visibility = ''
      requestAnimationFrame(() => flying.remove())
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
    setPhase('here')
  }, [size.w])

  const leaving = useRef(false)
  const close = async () => {
    if (leaving.current) return
    // from one photo to another: this one goes on to it
    const { past, goBack } = useUi.getState()
    if (past[past.length - 1]?.photo) return goBack()
    leaving.current = true
    clearMarks()
    stop()
    const el = frame(), img = el?.querySelector('img'), at = el && rectOf(el), src = img?.src
    setPhase('leaving')
    const ui = useUi.getState()
    // its panel goes with it: back to what was open before
    ui.set({ history: ui.history.filter((s) => s.kind !== 'photo'), dir: -1 })
    if (at && src) {
      // stays where it is while the view underneath gets ready
      const still = document.createElement('img'), base = root.current!.getBoundingClientRect()
      still.src = src
      still.style.cssText = `position:absolute;z-index:5;object-fit:cover;left:${at.x - base.left}px;top:${at.y - base.top}px;width:${at.w}px;height:${at.h}px`
      root.current!.append(still)
      track.current!.style.visibility = 'hidden'
      revealPhoto(id)
      await frames(3)
      const to = originOf(id), tile = tileOf(id)
      if (to) {
        if (tile) tile.style.visibility = 'hidden'
        const flying = fly(root.current!, src, at, to)
        still.remove()
        await flying
        if (tile) tile.style.visibility = ''
      } else await still.animate([{}, { opacity: 0, transform: 'scale(0.92)' }], { duration: calm() ? 1 : 220, easing: 'ease-out', fill: 'both' }).finished
    } else await new Promise((r) => setTimeout(r, calm() ? 0 : 200))
    leaving.current = false
    // another one was opened meanwhile
    if (useUi.getState().openPhoto === id) useUi.getState().goBack()
  }

  // ---- fingers, mouse, keys

  const fit = () => {
    const el = frame()
    return { w: el?.offsetWidth ?? 0, h: el?.offsetHeight ?? 0 }
  }
  const inside = (p: Pick<Pose, 'x' | 'y' | 's'>) => {
    const { size } = live.current, { w, h } = fit(), mx = Math.max(0, (w * p.s - size.w) / 2), my = Math.max(0, (h * p.s - size.h) / 2)
    return { s: p.s, x: Math.min(Math.max(p.x, -mx), mx), y: Math.min(Math.max(p.y, -my), my) }
  }
  /** as far as the original has pixels, at least 4 times */
  const maxZoom = () => Math.max(4, ((live.current.m.w ?? 0) / (fit().w || 1)) * 1.5)
  /** smaller than whole or bigger than the end: harder and harder */
  const stretch = (s: number) => {
    const max = maxZoom()
    return s < 1 ? 1 - (1 - s) * 0.4 : s > max ? max * (s / max) ** 0.3 : s
  }
  /** after a pinch: back to whole, or to the end, if it went beyond */
  const pinched = (cx: number, cy: number) => {
    const { s } = pose.current, max = maxZoom()
    settle(s < 1.02 ? { x: 0, y: 0, s: 1 } : inside(s > max ? zoomTo(max, cx, cy) : pose.current))
    setZoomed(s >= 1.02)
  }
  /** the point under the finger stays there */
  const zoomTo = (s: number, cx: number, cy: number, from: Pick<Pose, 'x' | 'y' | 's'> = pose.current) => {
    const r = stage.current!.getBoundingClientRect(), el = frame()
    // a video stands a little above the middle
    const px = cx - r.left - r.width / 2, py = cy - r.top - (el ? el.offsetTop + el.offsetHeight / 2 : r.height / 2)
    return { s, x: px - (px - from.x) * (s / from.s), y: py - (py - from.y) * (s / from.s) }
  }

  const showInfo = (on: boolean) => {
    if (on === info) return
    const ui = useUi.getState()
    clearMarks()
    if (!on) return ui.set({ photoInfo: false, history: ui.history.filter((s) => s.kind !== 'photo'), dir: -1 })
    if (!compact) ui.set({ photoInfo: true })
    setBare(false)
    select({ kind: 'photo', id })
  }

  /** a picture of a map: brings a spot of it (percent) to the middle, close enough to read it */
  const here = useHere(m, ([x, y]) => {
    if (open) showInfo(false)
    const { w, h } = fit(), s = Math.max(pose.current.s, Math.min(3, maxZoom()))
    settle(inside({ s, x: -(x / 100 - 0.5) * w * s, y: -(y / 100 - 0.5) * h * s }), 0.5)
  })

  const live = useRef({ go, close, list, idx, size, m, compact, open, info, showInfo })
  useEffect(() => {
    live.current = { go, close, list, idx, size, m, compact, open, info, showInfo }
  })
  /** when the photo was last dragged: the click after it means nothing */
  const dragged = useRef(0)
  const lastTap = useRef({ at: 0, x: 0, y: 0 })
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    const el = stage.current!
    const fingers = new Map<number, { x: number; y: number }>()
    let mode: '' | 'page' | 'pull' | 'pan' | 'pinch' | 'lift' = ''
    let from = { x: 0, y: 0, pose: { ...REST }, dist: 1, up: 0 }
    let last = { x: 0, y: 0, t: 0 }, speed = { x: 0, y: 0 }
    const begin = () => {
      const [a, b] = [...fingers.values()]
      from = { x: b ? (a.x + b.x) / 2 : a.x, y: b ? (a.y + b.y) / 2 : a.y, pose: { ...pose.current }, dist: b ? Math.hypot(a.x - b.x, a.y - b.y) : 1, up: up.current.at }
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as Element).closest('[data-editing],[data-controls],[data-words],a')) return
      // beside the text that was marked
      if (getSelection()?.type === 'Range') getSelection()!.removeAllRanges()
      stop()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
      speed = { x: 0, y: 0 }
      mode = fingers.size === 2 ? 'pinch' : ''
      // the whole photo is what one zooms
      if (mode && up.current.at) {
        mode = ''
        fingers.clear()
        if (live.current.open) live.current.showInfo(false)
        return
      }
      begin()
    }
    const move = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return
      if (personMenuBusy()) return void fingers.clear()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const dt = Math.max(1, e.timeStamp - last.t)
      speed = { x: 0.7 * speed.x + (0.3 * (e.clientX - last.x)) / dt, y: 0.7 * speed.y + (0.3 * (e.clientY - last.y)) / dt }
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
      const { size, list, idx, compact, open } = live.current
      if (mode === 'pinch' && fingers.size === 2) {
        const [a, b] = [...fingers.values()]
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2
        const s = stretch(from.pose.s * (Math.hypot(a.x - b.x, a.y - b.y) / from.dist))
        const p = zoomTo(s, from.x, from.y, from.pose)
        Object.assign(pose.current, { s: p.s, x: p.x + cx - from.x, y: p.y + cy - from.y, off: 0 })
        return apply()
      }
      const dx = e.clientX - from.x, dy = e.clientY - from.y
      if (!mode) {
        if (Math.hypot(dx, dy) < 7) return
        if (from.pose.s > 1.01) mode = 'pan'
        // with the mouse only what is zoomed in is moved; pages have keys
        else if (e.pointerType === 'mouse' && !compact) return
        else if (Math.abs(dx) > Math.abs(dy)) mode = 'page'
        // up and down is scrolling then (and `pulled` below)
        else if (open) mode = ''
        else if (compact) mode = dy > 0 && !up.current.at ? 'pull' : 'lift'
        else if (dy > 0) mode = 'pull'
        else live.current.showInfo(true)
        if (!mode) return void fingers.clear()
        if (mode === 'lift') {
          lifting.current?.stop()
          from.up = up.current.at
          setBare(false)
          startTransition(() => setRising(true))
        }
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* lifted already */
        }
      }
      if (mode === 'page') {
        const end = (dx > 0 && idx === 0) || (dx < 0 && idx === list.length - 1)
        pose.current.off = from.pose.off + (end ? dx * 0.3 : dx)
      } else if (mode === 'pull') {
        const gone = Math.min(1, Math.max(0, dy) / (size.h * 0.6))
        Object.assign(pose.current, { x: dx, y: dy, s: 1 - gone * 0.4, gone })
      } else if (mode === 'lift') {
        const at = from.up - dy / way()
        up.current.at = Math.min(1, Math.max(0, at))
        // further than up: it scrolls already
        if (scroller.current) scroller.current.scrollTop = Math.max(0, at - 1) * way()
      } else if (mode === 'pan') Object.assign(pose.current, { x: from.pose.x + dx, y: from.pose.y + dy })
      apply()
    }
    const lifted = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return
      const { size, list, idx, go, close } = live.current
      const was = mode
      if (was) dragged.current = e.timeStamp
      if (was === 'lift') letGo(-speed.y / way(), e.timeStamp - last.t)
      else if (was === 'pinch') {
        if (fingers.size) {
          // the other finger goes on moving it; how fast the two were says nothing about that one
          mode = 'pan'
          speed = { x: 0, y: 0 }
          last = { ...[...fingers.values()][0], t: e.timeStamp }
          return begin()
        }
        pinched(last.x, last.y)
      } else if (was === 'page') {
        const { off } = pose.current
        const dir = off < -size.w / 4 || speed.x < -0.4 ? 1 : off > size.w / 4 || speed.x > 0.4 ? -1 : 0
        const next = Math.sign(off) === -dir ? list[idx + dir] : undefined
        if (next) go(next)
        else settle({ off: 0 })
      } else if (was === 'pull') {
        if (pose.current.y > size.h * 0.16 || speed.y > 0.5) void close()
        else settle(REST)
      } else if (was === 'pan') {
        // glides on a little, unless the finger rested or the pinch before went beyond an end
        const glide = e.timeStamp - last.t < 80 ? 160 : 0
        if (pose.current.s < 1.02 || pose.current.s > maxZoom()) pinched(last.x, last.y)
        else settle(inside({ s: pose.current.s, x: pose.current.x + speed.x * glide, y: pose.current.y + speed.y * glide }), 0.5)
      }
      mode = ''
    }

    // ---- phone: up and down between the photo and what is known about it
    /** the finger is gone: on to where it was heading */
    const letGo = (v: number, rested: number) => {
      const fast = rested < 80 ? v : 0, to = up.current.at + fast * GLIDE > 0.5 ? 1 : 0
      const { info, showInfo } = live.current
      lift(to, fast)
      if (info !== !!to) showInfo(!!to)
    }
    /** pulling the page down when it is at its top; anything else in it scrolls by itself */
    let pull: { x: number; y: number; way: number; mode: '' | 'yes' | 'no' } | null = null
    let pulledAt = { y: 0, t: 0, v: 0 }
    const box = scroller.current!
    const pullStart = (e: TouchEvent) => {
      const { open } = live.current, at = e.target as Element
      const own = e.touches.length > 1 || at.closest('[data-editing],[data-controls],[data-row],input[type=range],.maplibregl-map')
      pull = null
      if (!open || own || box.scrollTop > 0) return
      const { clientX: x, clientY: y } = e.touches[0]
      pull = { x, y, way: at.closest('[data-known]') ? room.current.h * (1 - HERO) : way(), mode: '' }
      pulledAt = { y, t: e.timeStamp, v: 0 }
    }
    const pulling = (e: TouchEvent) => {
      if (!pull || pull.mode === 'no') return
      const { clientX: x, clientY: y } = e.touches[0], dy = y - pull.y
      if (!pull.mode) {
        // one that already scrolls cannot be stopped any more
        if (dy <= Math.abs(x - pull.x) || !e.cancelable || e.touches.length > 1 || personMenuBusy()) {
          if (dy || x !== pull.x) pull.mode = 'no'
          return
        }
        pull.mode = 'yes'
        lifting.current?.stop()
        ;(document.activeElement as HTMLElement | null)?.blur()
      }
      e.preventDefault()
      const dt = Math.max(1, e.timeStamp - pulledAt.t)
      pulledAt = { y, t: e.timeStamp, v: 0.7 * pulledAt.v + (0.3 * (y - pulledAt.y)) / dt }
      up.current.at = Math.min(1, Math.max(0, 1 - dy / pull.way))
      apply()
    }
    const pulled = (e: TouchEvent) => {
      if (pull?.mode === 'yes') {
        dragged.current = e.timeStamp
        letGo(-pulledAt.v / pull.way, e.timeStamp - pulledAt.t)
      }
      pull = null
    }
    box.addEventListener('touchstart', pullStart, { passive: true })
    box.addEventListener('touchmove', pulling, { passive: false })
    box.addEventListener('touchend', pulled)
    box.addEventListener('touchcancel', pulled)

    // ---- trackpad: a pinch zooms, two fingers move what is zoomed in, or page
    /** how far the fingers have zoomed, also beyond where the picture follows; 0: no pinch */
    let wants = 0
    let quiet: ReturnType<typeof setTimeout> | undefined
    const pinch = (by: number, x: number, y: number) => {
      if (live.current.open) return live.current.showInfo(false)
      if (!wants) {
        stop()
        pose.current.off = 0
        wants = pose.current.s
      }
      wants = Math.min(maxZoom() * 3, Math.max(0.3, wants * by))
      Object.assign(pose.current, inside(zoomTo(stretch(wants), x, y)))
      setZoomed(pose.current.s > 1.01)
      apply()
    }
    const pinchEnd = (x: number, y: number) => {
      clearTimeout(quiet)
      if (!wants) return
      wants = 0
      // what the trackpad still sends after this does not turn the page
      Object.assign(swipe, { at: performance.now(), done: true })
      pinched(x, y)
    }
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-row]')) return
      e.preventDefault()
      const { size, list, idx, go } = live.current
      const line = e.deltaMode ? 16 : 1, dx = e.deltaX * line, dy = e.deltaY * line
      const now = e.timeStamp
      if (e.ctrlKey || e.metaKey) {
        // a mouse wheel jumps in large steps, a trackpad glides in small ones
        pinch(Math.exp(-Math.max(-40, Math.min(40, dy)) * 0.012), e.clientX, e.clientY)
        // the wheel has no end: it is over when nothing came for a moment
        clearTimeout(quiet)
        quiet = setTimeout(() => pinchEnd(e.clientX, e.clientY), 160)
        return
      }
      const { compact, open, showInfo } = live.current
      if (compact && !wants && pose.current.s <= 1.01 && Math.abs(dy) > Math.abs(dx)) {
        const goes = now - swipe.at < 160
        swipe.at = now
        // what is left of the swipe that opened or closed it
        if (goes && swipe.done) return
        if (!goes) Object.assign(swipe, { done: false, sum: 0 })
        if (open && (dy > 0 || box.scrollTop > 0)) {
          box.scrollTop += dy
          return
        }
        swipe.sum += dy
        if (open ? swipe.sum > -40 : swipe.sum < 40) return
        swipe.done = true
        return showInfo(!open)
      }
      if (wants || pose.current.s > 1.01) {
        Object.assign(swipe, { at: now, done: true })
        if (wants) return
        stop()
        Object.assign(pose.current, inside({ s: pose.current.s, x: pose.current.x - dx, y: pose.current.y - dy }))
        return apply()
      }
      // one swipe on the trackpad, which keeps on sending for a while, is one page
      const goes = now - swipe.at < 160
      swipe.at = now
      if (goes && swipe.done) return
      if (!goes) Object.assign(swipe, { done: false, sum: 0 })
      swipe.sum += Math.abs(dx) > Math.abs(dy) ? dx : 0
      if (Math.abs(swipe.sum) < Math.min(60, size.w / 6)) return
      swipe.done = true
      go(list[idx + Math.sign(swipe.sum)])
    }
    const swipe = { at: 0, sum: 0, done: false }
    // on a touch screen Safari sends these too, but there the fingers are counted already
    let touching = false, scale = 1
    const touch = (e: TouchEvent) => (touching = e.touches.length > 0)
    const gesture = (e: Event) => {
      e.preventDefault()
      if (touching) return
      const g = e as GestureEvent
      if (g.type === 'gestureend') return pinchEnd(g.clientX, g.clientY)
      if (g.type === 'gesturechange') pinch(g.scale / scale, g.clientX, g.clientY)
      scale = g.scale || 1
    }
    const all = root.current!
    const touches = ['touchstart', 'touchend', 'touchcancel'] as const, gestures = ['gesturestart', 'gesturechange', 'gestureend']
    for (const t of touches) all.addEventListener(t, touch, { passive: true })
    for (const t of gestures) all.addEventListener(t, gesture)
    all.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', lifted)
    el.addEventListener('pointercancel', lifted)
    return () => {
      clearTimeout(quiet)
      box.removeEventListener('touchstart', pullStart)
      box.removeEventListener('touchmove', pulling)
      box.removeEventListener('touchend', pulled)
      box.removeEventListener('touchcancel', pulled)
      for (const t of touches) all.removeEventListener(t, touch)
      for (const t of gestures) all.removeEventListener(t, gesture)
      all.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', lifted)
      el.removeEventListener('pointercancel', lifted)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const tap = (e: React.MouseEvent) => {
    if (personMenuBusy() || e.timeStamp - dragged.current < 60) return
    if (useMarks.getState().edit) return setMarks({ edit: '' })
    if ((e.target as Element).closest('[data-words]')) return
    if (useMarks.getState().reading) return setMarks({ reading: false })
    if (open) return showInfo(false)
    const twice = e.timeStamp - lastTap.current.at < 320 && Math.hypot(e.clientX - lastTap.current.x, e.clientY - lastTap.current.y) < 30
    lastTap.current = { at: twice ? 0 : e.timeStamp, x: e.clientX, y: e.clientY }
    clearTimeout(tapTimer.current)
    if (twice) {
      if (!hasPicture(m)) return
      if (pose.current.s > 1.01) settle({ x: 0, y: 0, s: 1 })
      else settle(inside(zoomTo(2.5, e.clientX, e.clientY)))
    } else if (compact && !info) tapTimer.current = setTimeout(() => setBare((b) => !b), 260)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement
      if (e.defaultPrevented || at.closest?.('[role=dialog],[role=menu],[role=combobox],[data-slot=popover-content]')) return
      const typing = at.closest?.('input,textarea,[contenteditable=true]') as HTMLElement | null
      if (e.key === 'Escape') {
        e.preventDefault()
        if (typing) typing.blur()
        else if (useMarks.getState().edit) setMarks({ edit: '' })
        else if (live.current.open) live.current.showInfo(false)
        else void live.current.close()
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      e.preventDefault()
      live.current.go(live.current.list[live.current.idx + step])
    }
    // before the app's own Escape, which closes the panel
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  useEffect(() => () => clearMarks(), [])

  // ---- what is around it

  // closed with its X: stays closed for the next ones
  const wasInfo = useRef(info)
  useEffect(() => {
    if (wasInfo.current && !info && selection.kind === 'none' && !leaving.current) useUi.getState().set({ photoInfo: false })
    wasInfo.current = info
  }, [info, selection.kind])
  const { remove, asking } = useDelete(m, () => {
    const next = list[idx + 1] ?? list[idx - 1]
    if (next) go(next)
    else void close()
  })

  // ---- turning

  const turning = useRef(Promise.resolve())
  const swinging = useRef<{ stop: () => void } | null>(null)
  // the turned picture has taken over
  const turnedTo = turnOf(m)
  useLayoutEffect(() => {
    swinging.current?.stop()
    swinging.current = null
  }, [id, turnedTo])
  /** Turns it on the screen first; every click counts, also while it still turns. */
  const turn = (degrees: 90 | -90) => {
    const swing = async () => {
      const m = mediaOf(id), el = frame(), img = el?.querySelector('img')
      if (!m) return
      if (live.current.m.id === id && el && img && !leaving.current) {
        settle(REST, 0.2)
        const { size } = live.current, next = turnedMedia(m, degrees)
        const k = fitWidth(next, size.w, size.h) / el.offsetHeight
        // the names on it are upright again once it is
        const marks = track.current?.querySelector<HTMLElement>('[data-over]')
        if (marks) marks.style.visibility = 'hidden'
        const moving = img.animate([{ transform: 'none' }, { transform: `rotate(${degrees}deg) scale(${k})` }], { duration: calm() ? 1 : 300, easing: EASE, fill: 'forwards' })
        // the turned picture is ready before it takes over, so nothing flickers
        const ready = Promise.all(([400, 1600] as const).map((px) => mediaSrc(next, px))).then(async ([small, big]) => {
          const src = big ?? small
          if (!src) return
          const image = new Image()
          image.src = src
          await image.decode().catch(() => {})
        })
        await Promise.all([moving.finished.catch(() => {}), ready])
        const done = new Promise<void>((resolve) => {
          const stop = () => {
            moving.cancel()
            if (marks) marks.style.visibility = ''
            resolve()
          }
          swinging.current = { stop }
          setTimeout(stop, 1000)
        })
        turnMedia(id, user, degrees)
        await done
      } else turnMedia(id, user, degrees)
    }
    turning.current = turning.current.then(swing, swing)
  }

  const { busy, share } = useShare(m)
  const [menuOpen, setMenuOpen] = useState(false)
  const openMenu = (on: boolean) => {
    setMenuOpen(on)
    if (on) prepareShare(m)
  }
  /** why it could not become the profile picture */
  const [failed, setFailed] = useState('')
  useEffect(() => {
    if (!failed) return
    const gone = setTimeout(() => setFailed(''), 5000)
    return () => clearTimeout(gone)
  }, [failed])
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; mark: string; /** marked, or written there, or else in all of it */ words: string } | null>(null)
  const release = useRef<(() => void) | null>(null)
  useEffect(() => () => release.current?.(), [])
  const marked = menuAt?.mark ? m.links.find((l) => l.id === menuAt.mark) : undefined
  const menuFace = menuAt && openFaces(m).find(({ face }) => sameMoment(face, spotAt(m, KIND.org, 0, 0)) && Math.hypot(face.x - menuAt.x, (face.y - menuAt.y) * ((m.h ?? 1) / (m.w ?? 1))) < face.r)

  const hidden = phase !== 'here' || bare || !!edit
  const fade = cn('transition-opacity duration-200', hidden && 'pointer-events-none opacity-0')
  // glass fades layer by layer: inside something half transparent nothing shines through it
  const chrome = cn('glass-fades', hidden && 'glass-gone pointer-events-none')
  // with several persons it would not be clear whose: then it is in the menu of each of them
  const persons = new Set(m.links.filter((l) => isPersonLink(doc, l)).map((l) => resolveWho(doc, l.thing)))
  const only = persons.size === 1 && hasPicture(m) && !m.deletedAt ? [...persons][0] : undefined
  const sends = sendWay(m), turns = !compact && isPicture(m) && !m.deletedAt
  const menu = (
    <DropdownMenuContent align="end" sideOffset={8} className={only ? 'w-64 pointer-coarse:w-72' : 'w-52 pointer-coarse:w-64'}>
      {sends === 'share' && (
        <MenuItem closeOnClick={false} disabled={busy} onClick={() => void share().then((done) => done && setMenuOpen(false))}>
          {busy ? <Loader className="animate-spin" /> : <Share />} {tr('common.share')}
        </MenuItem>
      )}
      {sends === 'save' && (
        <MenuItem render={<a onClick={(e) => fromHere(e, m)} href={downloadUrl(id)} download={m.name} target="_blank" rel="noreferrer" />}>
          <Download /> {tr('common.load')}
        </MenuItem>
      )}
      {/* phone: at the bottom */}
      {turns && (
        <>
          <MenuItem closeOnClick={false} onClick={() => turn(-90)}>
            <RotateCcwSquare /> {tr('photoViewer.turn-left')}
          </MenuItem>
          <MenuItem closeOnClick={false} onClick={() => turn(90)}>
            <RotateCwSquare /> {tr('photoViewer.turn-right')}
          </MenuItem>
        </>
      )}
      {only && <ProfilePhotoItem m={m} id={only} onFail={setFailed} />}
      {(sends || turns || only) && <MenuSeparator />}
      <MenuItem variant={m.deletedAt ? 'default' : 'destructive'} onClick={remove}>
        {m.deletedAt ? <ArchiveRestore /> : <Trash />} {m.deletedAt ? tr('common.restore') : tr('common.delete')}
      </MenuItem>
    </DropdownMenuContent>
  )
  return (
    <div ref={root} role="group" aria-label={tr('common.photo')} data-photo-viewer style={{ '--bar-b': 'max(0.75rem, calc(var(--safe-b) - 0.4rem))' } as React.CSSProperties} className={cn('absolute inset-0 overflow-hidden select-none', compact ? 'z-30' : 'z-16', phase === 'leaving' && 'pointer-events-none')}>
      <div className={cn('absolute inset-0 transition-opacity duration-300', phase === 'here' ? 'opacity-100' : 'opacity-0')}>
        <div ref={ground} className={cn('absolute inset-0 transition-colors duration-300', bare ? 'bg-black' : compact ? 'bg-white dark:bg-black' : 'bg-background')} />
        {/* under it: what is known about the photo stands on this */}
      </div>
      <div ref={notch} aria-hidden className="absolute top-0 h-(--safe-t)" />
      {/* phone: photo and what is known about it are one page */}
      <div ref={scroller} className={cn(compact ? '[container-type:size] absolute inset-0 overflow-x-hidden overscroll-contain [scrollbar-width:none]' : 'contents', compact && (open ? 'overflow-y-auto' : 'overflow-y-hidden'))}>
      <div className={compact ? 'relative flow-root min-h-full' : 'contents'}>
      <ContextMenu
        onOpenChange={(open, d) => {
          if (!open) {
            release.current?.()
            release.current = null
            return
          }
          const p = pointOf(d.event as Event | undefined), el = frame()
          if (!p || !el || !hasPicture(m) || edit || m.deletedAt || el.querySelector('video[data-playing]')) return d.cancel()
          const r = el.getBoundingClientRect()
          const x = ((p.x - r.left) / r.width) * 100, y = ((p.y - r.top) / r.height) * 100
          if (x < 0 || x > 100 || y < 0 || y > 100) return d.cancel()
          const line = p.target?.closest('[data-words]'), marked = getSelection(), over = track.current?.querySelector('[data-over]')
          const words = (over?.contains(marked?.anchorNode ?? null) && marked?.toString().trim()) || (line ? [line] : [...(over?.querySelectorAll('[data-words]') ?? [])]).map((l) => l.textContent).join('').trim()
          setMenuAt({ x, y, mark: p.target?.closest<HTMLElement>('[data-mark]')?.dataset.mark ?? '', words })
          release.current ??= holdMenu()
        }}
      >
        <ContextMenuTrigger
          render={
            <div
              ref={stage}
              className={cn('absolute', open ? 'touch-pan-y' : 'touch-none', noCallout, compact ? 'inset-x-0 top-0 h-[100cqh]' : 'top-[calc(var(--edge-t)+3.75rem)] right-[calc(var(--pane-r,0px)+1.5rem)] bottom-[calc(var(--edge-b)+4rem)] left-[calc(var(--pane-l,0px)+1.5rem)]')}
              onClick={tap}
            />
          }
        >
          <div ref={track} className="absolute inset-0">
            {size.w > 0 &&
              [idx - 1, idx, idx + 1].map((i) => {
                const one = list[i] ? mediaOf(list[i]) : undefined
                if (one && isVideo(one)) return <VideoSlide key={one.id} m={one} now={i === idx} w={size.w} h={size.h} left={(i - idx) * stride(size.w)} show={i === idx && phase === 'here' && info} bare={bare || !!edit || phase !== 'here'} foot={!compact ? '0px' : open ? `calc(${(1 - HERO) * 100}% + 0.75rem)` : `calc(var(--bar-b) + ${list.length > 1 ? 6.75 : 3.75}rem)`} compact={compact} />
                return one && <Slide key={one.id} m={one} now={i === idx} w={size.w} h={size.h} left={(i - idx) * stride(size.w)} zoomed={i === idx && zoomed} show={i === idx && phase === 'here' && info} compact={compact} />
              })}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60 pointer-coarse:w-72">
          <MenuGroup>
            {marked ? (
              <>
                <MenuLabel className="truncate">{isUnnamed(marked) ? tr('common.unnamed') : thingTitle(doc, resolveWho(doc, marked.thing))}</MenuLabel>
                {isUnnamed(marked) && (
                  <MenuItem onClick={() => setTimeout(() => nameLink(marked), 60)}>
                    <Tag /> {tr('photoViewer.name-it')}
                  </MenuItem>
                )}
                {!isUnnamed(marked) && <ProfilePhotoItem m={m} id={resolveWho(doc, marked.thing)} onFail={setFailed} />}
                <MenuItem onClick={() => editSpot(m, user, marked, isPersonLink(doc, marked))}>
                  <Pencil /> {tr('common.location-change')}
                </MenuItem>
                <MenuItem onClick={() => unlinkMedia(id, user, marked.id)}>
                  <X /> {isVideo(m) ? tr('common.remove') : tr('photoViewer.remove-from-photo')}
                </MenuItem>
              </>
            ) : (
              <>
                {menuAt?.words && (
                  <>
                    <MenuItem onClick={() => void navigator.clipboard?.writeText(menuAt.words)}>
                      <Copy /> {tr('photoViewer.copy-text')}
                    </MenuItem>
                    <MenuSeparator />
                  </>
                )}
              {TAG_KINDS.map(({ kind, add }) => {
                const Icon = kind === KIND.person ? User : kind === KIND.org ? Building : kind === KIND.topic ? Lightbulb : MapPin
                return (
                  <MenuItem key={kind} onClick={() => menuAt && setTimeout(() => setMarks({ adding: { kind, shape: spotAt(m, kind, menuAt.x, menuAt.y), key: Date.now() } }), 60)}>
                    <Icon /> {add}
                  </MenuItem>
                )
              })}
              {menuFace && (
                <MenuItem onClick={() => dropSpot(m, user, { shape: circleOf(menuFace.face) })}>
                  <UserX /> {tr('common.no-face')}
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                onClick={() => {
                  const box = stage.current?.querySelector('[data-now]')?.getBoundingClientRect()
                  if (menuAt && box) setTimeout(() => newComment({ on: id, x: Math.round(menuAt.x * 100) / 100, y: Math.round(menuAt.y * 100) / 100, ...(spotAt(m, KIND.org, 0, 0).at === undefined ? {} : { start: spotAt(m, KIND.org, 0, 0).at }) }, new DOMRect(box.x + (menuAt.x / 100) * box.width, box.y + (menuAt.y / 100) * box.height, 1, 1)), 60)
                }}
              >
                <AddComment className="text-comment" /> {tr('common.note')}
              </MenuItem>
              <MenuItem onClick={() => menuAt && markUnnamed(m, user, true, menuAt.x, menuAt.y)}>
                <FaceUnknown /> {tr('photoViewer.unknown-person')}
              </MenuItem>
              <MenuItem onClick={() => menuAt && markUnnamed(m, user, false, menuAt.x, menuAt.y)}>
                <SquareDashed /> {tr('photoViewer.unknown-thing')}
              </MenuItem>
              </>
            )}
          </MenuGroup>
        </ContextMenuContent>
      </ContextMenu>
      {failed && (
        <div role="status" className="pointer-events-none absolute inset-x-4 top-[calc(var(--safe-t)+4.5rem)] z-20 mx-auto w-fit max-w-sm rounded-2xl bg-background">
          <Notice tone="danger">{failed}</Notice>
        </div>
      )}
      {compact && (info || rising) && (
        <div
          ref={sheet}
          data-known
          inert={!open}
          className={cn('relative z-1 bg-[#f2f2f7] pt-4 pb-[calc(var(--bar-b)+3.5rem)] transition-opacity duration-200 dark:bg-black dark:[--background:#1c1c1e] [&_.rounded-2xl]:rounded-[1.6rem]', phase !== 'here' && 'opacity-0')}
          style={{ marginTop: `${HERO * 100}cqh`, minHeight: `${(1 - HERO) * 100}cqh` }}
        >
          <div className="mx-auto max-w-2xl px-1">
            <PhotoPanel key={id} id={id} />
          </div>
        </div>
      )}
      </div>
      </div>

      {compact ? (
        <>
          <div data-fades className="pointer-events-none absolute inset-x-0 top-[calc(var(--safe-t)+0.5rem)] z-10">
            <div className={cn('grid grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] items-center gap-2 pr-[max(1rem,var(--safe-r))] pl-[max(1rem,var(--safe-l))]', chrome, !hidden && '[&>*]:pointer-events-auto')}>
              <MainNav onBack={() => void close()} />
              {takenAt(m) ? (
                <GlassGroup className="h-(--ctl) min-w-38 flex-col justify-center px-5 text-center text-base leading-tight font-semibold whitespace-nowrap">
                  {dayWords(takenAt(m), true)}
                  {clock(takenAt(m)) && <span className="text-xs leading-tight font-normal">{clock(takenAt(m))}</span>}
                </GlassGroup>
              ) : (
                <span />
              )}
              <DropdownMenu open={menuOpen} onOpenChange={openMenu}>
                <DropdownMenuTrigger render={<GlassButton />} className="size-(--ctl) justify-self-end" title={tr('common.more')} aria-label={tr('common.more')}>
                  <Ellipsis className="size-6" />
                </DropdownMenuTrigger>
                {menu}
              </DropdownMenu>
            </div>
          </div>
          {/* stays when what is known about the photo is up */}
          <div className={cn('pointer-events-none absolute inset-x-0 bottom-(--bar-b) z-10 flex justify-center [&_svg]:size-6', chrome, !hidden && '[&>*]:pointer-events-auto')}>
            <GlassGroup className="h-12 px-1.5 [&>button]:flex [&>button]:h-full [&>button]:w-14 [&>button]:items-center [&>button]:justify-center">
              <PhotoStepsButton m={m} />
              <button title={tr('common.details')} aria-label={tr('common.details')} aria-pressed={info} onClick={() => showInfo(!info)}>
                <Info filled={info} />
              </button>
              <TextButton m={m} compact onStart={() => open && showInfo(false)} />
              {!m.deletedAt && <CommentButton onStart={() => open && showInfo(false)} />}
              {isPicture(m) && !m.deletedAt && (
                <button title={tr('photoViewer.turn-left')} aria-label={tr('photoViewer.turn-left')} onClick={() => (open && showInfo(false), turn(-90))}>
                  <RotateCcwSquare />
                </button>
              )}
            </GlassGroup>
          </div>
        </>
      ) : (
        <div className={cn('pointer-events-none absolute inset-x-0 top-(--edge-t) z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2 pr-[calc(var(--pane-r,0px)+var(--edge-r))] pl-[calc(var(--pane-l,0px)+var(--edge-l))]', chrome, !hidden && '[&>*]:pointer-events-auto')}>
          <MainNav forward onBack={() => void close()} />
          {takenAt(m) ? (
            <GlassGroup className="h-(--ctl) min-w-0 shrink flex-col justify-center px-4 text-center text-sm leading-tight font-medium whitespace-nowrap">
              {dayWords(takenAt(m), true)}
              {clock(takenAt(m)) && <span className="text-2xs leading-tight font-normal text-muted-foreground">{clock(takenAt(m))}</span>}
            </GlassGroup>
          ) : (
            <span />
          )}
          <GlassGroup className="h-(--ctl) justify-self-end px-1 [&_svg]:size-5 [&>button]:flex [&>button]:size-10 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:transition-colors [&>button:hover]:bg-sidebar-accent">
            <PhotoStepsButton m={m} />
            <TextButton m={m} />
            {!m.deletedAt && <CommentButton />}
            <button title={tr('common.details')} aria-label={tr('common.details')} aria-pressed={info} className={cn(info && 'bg-foreground/10')} onClick={() => showInfo(!info)}>
              <Info />
            </button>
            <DropdownMenu open={menuOpen} onOpenChange={openMenu}>
              <DropdownMenuTrigger title={tr('common.more')} aria-label={tr('common.more')}>
                <Ellipsis />
              </DropdownMenuTrigger>
              {menu}
            </DropdownMenu>
          </GlassGroup>
        </div>
      )}
      {asking}

      {here.fit && !m.deletedAt && (
        <div data-fades className={cn('pointer-events-none absolute left-1/2 z-10 -translate-x-1/2', compact ? 'top-[calc(var(--safe-t)+4rem)]' : 'top-[calc(var(--edge-t)+3.25rem)]')}>
          <span className={chrome}>
            <HerePill {...here} className={cn(!hidden && 'pointer-events-auto')} />
          </span>
        </div>
      )}

      {list.length > 1 && (
        <div data-fades={compact || undefined} className={cn('absolute z-10', compact ? 'inset-x-0 bottom-[calc(var(--bar-b)+3.9rem)] h-9' : 'right-(--pane-r) bottom-(--edge-b) left-(--pane-l) h-11')}>
          <div className={cn('absolute inset-0', fade, (adding || !!edit) && 'pointer-events-none')}>
            <Strip list={list} idx={idx} go={go} {...(compact ? SMALL : LARGE)} />
          </div>
        </div>
      )}
    </div>
  )
}

/** How wide a picture is where it is seen whole; tiny ones are not blown up to the whole screen. */
function fitWidth(m: Media, w: number, h: number, ratio = m.w && m.h ? m.w / m.h : 1.5) {
  return Math.min(w, h * ratio, m.w ? Math.max(m.w * 1.5, 320) : Infinity)
}

/** One picture in the row: as big as it fits, above it who is on it. */
function Slide({ m, now, w, h, left, zoomed, show, compact }: { m: Media; now: boolean; w: number; h: number; left: number; zoomed: boolean; show: boolean; compact: boolean }) {
  const picture = isPicture(m), commenting = useMarks((s) => s.commenting)
  const preview = useAnySrc(m, 1600, picture)
  const turn = turnOf(m), [whole, setWhole] = useState({ turn, src: '' })
  const full = whole.turn === turn ? whole.src : ''
  const [natural, setNatural] = useState(0)
  useEffect(() => {
    if (!zoomed || full || !picture) return
    let alive = true
    void fullSrc(m).then(async (src) => {
      if (!src) return
      // shown when it is ready, so nothing flickers
      const img = new Image()
      img.src = src
      await img.decode().catch(() => {})
      if (alive) setWhole({ turn, src })
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomed, full, turn])
  const src = full || preview
  const ratio = m.w && m.h ? m.w / m.h : natural || 1.5
  const fw = fitWidth(m, w, h, ratio)
  return (
    // clipped at the sides: what fills the room at the top does not reach into the next one
    <div className="absolute inset-y-0 flex items-center justify-center max-lg:overflow-x-clip" style={{ left, width: w }}>
      {picture && (src || m.preview !== 'client') ? (
        <div data-frame data-now={now || undefined} className="relative shrink-0 will-change-transform" style={{ width: fw, height: fw / ratio }}>
          {src ? (
            <img src={src} alt={m.props.title ?? ''} draggable={false} className="pointer-events-none size-full object-contain" onLoad={(e) => !m.w && setNatural(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
          ) : (
            <span className="flex size-full items-center justify-center bg-foreground/5">
              <Loader className="size-6 animate-spin text-muted-foreground" />
            </span>
          )}
        </div>
      ) : (
        <div data-frame data-now={now || undefined} className="flex max-w-80 flex-col items-center gap-3 px-6 text-center">
          <FileIcon m={m} className="size-20 text-muted-foreground" />
          <p className="max-w-full font-medium break-words select-text">{m.name}</p>
          <p className="text-sm text-muted-foreground">{[fileType(m), bytes(m.size)].filter(Boolean).join(' · ')}</p>
          {m.ready && (
            <GlassGroup as="a" href={fileUrl(m.id)} onClick={(e: React.MouseEvent) => fromHere(e, m)} target="_blank" rel="noreferrer" className="mt-2 h-11 gap-2 px-5 text-sm font-medium">
              <ExternalLink className="size-4" /> {tr('common.open')}
            </GlassGroup>
          )}
        </div>
      )}
      {picture && now && src && (
        // not inside the picture: that is one bitmap to the browser, blown up when zoomed in. This one really gets bigger, so lines and names are drawn sharp
        <div
          data-over
          className="pointer-events-none absolute top-1/2 left-1/2"
          style={{ width: `calc(${fw}px * var(--z, 1))`, height: `calc(${fw / ratio}px * var(--z, 1))`, transform: 'translate(calc(-50% + var(--x, 0px)), calc(-50% + var(--y, 0px)))' }}
        >
          <PhotoText m={m} ratio={ratio} compact={compact} />
          <MarksLayer m={m} show={show} />
          <CommentLayer on={m.id} adding={commenting} onAdded={() => setMarks({ commenting: false })} />
          <HereDot m={m} />
        </div>
      )}
    </div>
  )
}

/** For fingers: then the text in the picture can be marked. Only there where something is written in it. */
function TextButton({ m, compact = false, onStart }: { m: Media; compact?: boolean; onStart?: () => void }) {
  const on = useMarks((s) => s.reading), some = useWords(m).length > 0
  if (!some || !withFingers(compact)) return null
  return (
    <button title={tr('photoViewer.mark-text')} aria-label={tr('photoViewer.mark-text')} aria-pressed={on} className={cn(on && 'text-[#0a84ff]')} onClick={() => (onStart?.(), getSelection()?.removeAllRanges(), setMarks({ reading: !on, commenting: false }))}>
      <ScanText />
    </button>
  )
}

/** Then a tap into the picture says where the comment is. */
function CommentButton({ onStart }: { onStart?: () => void }) {
  const on = useMarks((s) => s.commenting)
  return (
    <button title={on ? tr('comments.tap-spot') : tr('notes.add')} aria-label={tr('notes.add')} aria-pressed={on} className={cn(on && 'bg-comment/30')} onClick={() => (onStart?.(), setMarks({ commenting: !on, reading: false }))}>
      <AddComment className="text-comment" />
    </button>
  )
}

type Sizes = { /** of all but the open one */ thumb: number; high: number; gap: number; /** around the open one */ air: number }
const LARGE: Sizes = { thumb: 28, high: 40, gap: 2, air: 6 }, SMALL: Sizes = { thumb: 20, high: 30, gap: 3, air: 11 }

/** The ones before and after, small; the row moves under the middle. A finger can pull it along. */
function Strip({ list, idx, go, thumb, high, gap, air }: { list: string[]; idx: number; go: (id: string | undefined) => void } & Sizes) {
  const pull = useRef<{ x: number; idx: number; moved: boolean } | null>(null)
  const now = mediaOf(list[idx])
  const wide = Math.min(high * 1.8, Math.max(thumb, high * (now?.w && now.h ? now.w / now.h : 1))), extra = (wide - thumb) / 2 + air
  return (
    <div
      className="absolute inset-0 touch-none overflow-hidden"
      style={{ maskImage: 'linear-gradient(to right, transparent, #000 12%, #000 88%, transparent)' }}
      onPointerDown={(e) => (pull.current = { x: e.clientX, idx, moved: false })}
      onPointerMove={(e) => {
        const p = pull.current
        if (!p || !e.buttons) return
        const by = Math.round((p.x - e.clientX) / (thumb + gap))
        if (Math.abs(p.x - e.clientX) > 6) p.moved = true
        if (p.moved) go(list[Math.min(list.length - 1, Math.max(0, p.idx + by))])
      }}
      onPointerLeave={() => (pull.current = null)}
    >
      {list.slice(Math.max(0, idx - 30), idx + 31).map((id, n) => {
        const d = Math.max(0, idx - 30) + n - idx
        return <Thumb key={id} id={id} now={!d} width={d ? thumb : wide} height={high} x={d * (thumb + gap) + Math.sign(d) * extra} onClick={() => !pull.current?.moved && go(id)} />
      })}
    </div>
  )
}
function Thumb({ id, now, width, height, x, onClick }: { id: string; now: boolean; width: number; height: number; x: number; onClick: () => void }) {
  const m = mediaOf(id)
  const src = useMediaSrc(m, 64, !!m && hasPicture(m) && !now), sharp = useMediaSrc(m, 400, !!m && hasPicture(m) && now)
  if (!m) return null
  return (
    <button
      tabIndex={-1}
      aria-label={m.props.title || m.name}
      className={cn('absolute top-0.5 left-1/2 flex items-center justify-center overflow-hidden bg-foreground/10 text-muted-foreground transition-[transform,width,border-radius] duration-250 ease-out', now ? 'rounded-md' : 'rounded-sm')}
      style={{ width, height, transform: `translateX(calc(-50% + ${x}px))` }}
      onClick={onClick}
    >
      {(sharp ?? src) ? <img src={sharp ?? src} alt="" draggable={false} className="size-full object-cover" /> : !isPicture(m) && <FileIcon m={m} className="size-4" />}
    </button>
  )
}
