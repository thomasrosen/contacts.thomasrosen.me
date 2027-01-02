import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { animate } from 'motion'
import { AddComment, ArchiveRestore, FaceUnknown, Download, Ellipsis, Info, Loader, Pencil, RotateCcwSquare, RotateCwSquare, Share, ScanText, SquareDashed, Tag, Trash, User, UserX, Building, Copy, Lightbulb, MapPin, X } from '@/components/icons'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useOnlyPicture } from '@/lib/topLayer'
import { cn } from '@/lib/utils'
import { circleOf, hasPicture, isDocument, isPicture, isVideo, sameMoment, takenAt, turnOf, type Media } from '@/model/media'
import { mediaOf, patchMedia, turnedMedia, turnMedia, unlinkMedia, useMediaVersion } from '@/model/mediaStore'
import { downloadUrl, mediaSrc } from '@/model/mediaPictures'
import { paperFile, paperSrc, turnWhole, wholeOf, wholeSrc } from '@/model/paper'
import { turnPaper } from '@/model/paperFit'
import { resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { openFaces } from '@/model/faces'
import { dropSpot, isUnnamed } from '@/model/unnamed'
import { useSelection, useUi } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { DocumentPage } from '../doc/DocumentPage'
import { photoPulled } from '../edgeSwipe'
import { StepsPlace } from '../SheetNav'
import { Notice } from '../Notice'
import { holdMenu, noCallout, personMenuBusy, pointOf } from '../PersonActions'
import { clock, dayWords } from './format'
import { newComment } from '../comments/commenting'
import { clearMarks, editSpot, isPersonLink, markUnnamed, nameLink, setMarks, spotAt, useMarks } from './marks'
import { HerePill, useHere } from './Here'
import { originOf, revealPhoto, takeOrigin, tileOf } from './open'
import { AreasMenu } from '../AreaPicker'
import { PhotoPanel } from './PhotoPanel'
import { useWords, withFingers } from './PictureText'
import { usePaper } from './paper'
import { ProfilePhotoItem } from './ProfilePhotoItem'
import { fromHere, prepareShare, saveFile, sendWay, useShare } from './share'
import { VideoSlide } from './VideoSlide'
import { usePhotos } from './Photos'
import { PhotoStepsButton } from './Steps'
import { TAG_KINDS, thingTitle } from './things'
import { useDelete } from './useDelete'
import { REST, SMALL, LARGE, fitWidth, fly, rectOf, frames, calm, HERO, EASE, type Pose } from './photoMove'
import { Slide } from './PhotoSlide'
import { ViewerStrip } from './ViewerStrip'
import { photoGestures } from './photoGestures'
import { MenuHelp } from '../Help'
import { FrameCorners, OVER_SHEET } from '../FrameCorners'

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
  /** only the sheet of paper on it is shown */
  const sheetOf = usePaper(m), flat = sheetOf.shown
  /** phone: what is known about it is up. While a spot is moved the whole photo is needed. */
  const open = compact && info && !edit

  const root = useRef<HTMLDivElement>(null), ground = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), notch = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [phase, setPhase] = useState<'coming' | 'here' | 'leaving'>('coming')
  /** phone: only the picture, nothing over it */
  const [bare, setBare] = useState(false)
  useEffect(() => {
    useOnlyPicture.setState({ on: bare && phase === 'here' })
    return () => useOnlyPicture.setState({ on: false })
  }, [bare, phase])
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
      // back was tapped once more meanwhile: it is gone already
      if (!root.current) return
      const to = originOf(id), tile = tileOf(id)
      if (to) {
        if (tile) tile.style.visibility = 'hidden'
        const flying = fly(root.current, src, at, to)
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

  const live = useRef({ go, close, list, idx, size, m, compact, open, info, showInfo, flat })
  useEffect(() => {
    live.current = { go, close, list, idx, size, m, compact, open, info, showInfo, flat }
  })
  /** when the photo was last dragged: the click after it means nothing */
  const dragged = useRef(0)
  const lastTap = useRef({ at: 0, x: 0, y: 0 })
  const tapTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => photoGestures({ stage, root, scroller, live, room, pose, up, lifting, dragged, stop, apply, settle, lift, way, inside, maxZoom, stretch, pinched, zoomTo, setZoomed, setBare, setRising }), [])

  // a finger from the edge pulls it away as one that pulls it down does
  useEffect(() => {
    let from = REST
    return photoPulled({
      ready: () => !live.current.open && !leaving.current && !useMarks.getState().edit,
      start: () => {
        stop()
        from = { ...pose.current }
      },
      move: (part, dx, dy) => {
        Object.assign(pose.current, { x: from.x + dx, y: from.y + dy, s: from.s * (1 - part * 0.4), gone: part })
        apply()
      },
      end: (away) => (away ? void live.current.close() : settle(from)),
    })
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
  const turnedTo = turnOf(m), paperSrcNow = flat?.src
  useLayoutEffect(() => {
    swinging.current?.stop()
    swinging.current = null
  }, [id, turnedTo, paperSrcNow])
  /** Turns it on the screen first; every click counts, also while it still turns. */
  const turn = (degrees: 90 | -90) => {
    const swing = async () => {
      const m = mediaOf(id), el = frame(), img = el?.querySelector('img')
      if (!m) return
      if (live.current.m.id === id && el && img && !leaving.current) {
        settle(REST, 0.2)
        // a sheet of paper is turned on its own, the photo stays as it is
        const { size, flat } = live.current, { paper } = m.props, whole = flat?.whole && wholeOf(m), all = whole && turnWhole(whole, degrees / 90), alone = flat?.paper && paper ? turnPaper(paper, degrees / 90) : undefined, turned = all ?? alone
        const next = alone ? { ...m, props: { ...m.props, paper: alone } } : turned ? m : turnedMedia(m, degrees)
        const k = fitWidth(next, size.w, size.h, turned?.ratio) / el.offsetHeight
        // the names on it are upright again once it is
        const marks = track.current?.querySelector<HTMLElement>('[data-over]')
        if (marks) marks.style.visibility = 'hidden'
        const moving = img.animate([{ transform: 'none' }, { transform: `rotate(${degrees}deg) scale(${k})` }], { duration: calm() ? 1 : 300, easing: EASE, fill: 'forwards' })
        // the turned picture is ready before it takes over, so nothing flickers
        const ready = Promise.all(all ? [null, wholeSrc(all)] : alone ? [null, paperSrc(next)] : ([400, 1600] as const).map((px) => mediaSrc(next, px))).then(async ([small, big]) => {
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
        if (all) for (const { m, piece } of all.parts) patchMedia(m.id, { by: user, props: { piece } })
        else if (alone) patchMedia(id, { by: user, props: { paper: { ...alone, auto: undefined } } })
        else turnMedia(id, user, degrees)
        await done
      } else turnMedia(id, user, degrees)
    }
    turning.current = turning.current.then(swing, swing)
  }

  const { busy, share } = useShare(m)
  const [menuOpen, setMenuOpen] = useState(false)
  const openMenu = (on: boolean) => {
    setMenuOpen(on)
    // what is shown is what is given away
    if (on && flat) void paperFile(m)
    else if (on) prepareShare(m)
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
        <MenuItem closeOnClick={false} disabled={busy} onClick={() => void (flat ? paperFile(m) : Promise.resolve(null)).then((file) => share(file ?? undefined)).then((done) => done && setMenuOpen(false))}>
          {busy ? <Loader className="animate-spin" /> : <Share />} {tr('common.share')}
        </MenuItem>
      )}
      {sends === 'save' && (
        <MenuItem render={<a onClick={(e) => (flat ? saveFile(e, paperFile(m)) : fromHere(e, m))} href={downloadUrl(id)} download={m.name} target="_blank" rel="noreferrer" />}>
          <Download /> {tr('common.load')}
        </MenuItem>
      )}
      {/* phone: at the bottom */}
      {turns && (
        <>
          <MenuItem closeOnClick={false} onClick={() => turn(-90)}>
            <RotateCcwSquare /> {tr('common.turn-left')}
          </MenuItem>
          <MenuItem closeOnClick={false} onClick={() => turn(90)}>
            <RotateCwSquare /> {tr('photoViewer.turn-right')}
          </MenuItem>
        </>
      )}
      {only && <ProfilePhotoItem m={m} id={only} onFail={setFailed} />}
      {!m.deletedAt && <AreasMenu files={[id]} />}
      {(sends || turns || only) && <MenuSeparator />}
      <MenuItem variant={m.deletedAt ? 'default' : 'destructive'} onClick={remove}>
        {m.deletedAt ? <ArchiveRestore /> : <Trash />} {m.deletedAt ? tr('common.restore') : tr('common.delete')}
      </MenuItem>
      <MenuHelp id="photos" />
    </DropdownMenuContent>
  )
  const paperSwitch = (m.props.paper || wholeOf(m)) && !m.deletedAt && <PaperSwitch waiting={sheetOf.on && !flat} className={compact ? 'h-10' : 'h-(--ctl)'} />
  return (
    <div ref={root} role="group" aria-label={tr('common.photo')} data-photo-viewer data-shows={id} data-picks="file" style={{ '--bar-b': 'calc(var(--edge-b) + 3.5rem)' } as React.CSSProperties} className={cn('absolute inset-0 overflow-hidden select-none', compact ? OVER_SHEET : 'z-16', phase === 'leaving' && 'pointer-events-none')}>
      <div className={cn('absolute inset-0 transition-opacity duration-300', phase === 'here' ? 'opacity-100' : 'opacity-0')}>
        <div ref={ground} className={cn('absolute inset-0 transition-colors duration-300', bare ? 'bg-black' : compact ? 'bg-white dark:bg-black' : 'bg-background')} />
        {/* under it: what is known about the photo stands on this */}
      </div>
      {compact && <FrameCorners className={cn('transition-opacity duration-300', phase === 'here' ? 'opacity-100' : 'opacity-0')} />}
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
          // where somebody is can only be said on the photo
          if (flat && !words) return d.cancel()
          setMenuAt({ x, y, mark: p.target?.closest<HTMLElement>('[data-mark]')?.dataset.mark ?? '', words })
          release.current ??= holdMenu()
        }}
      >
        <ContextMenuTrigger
          render={
            <div
              ref={stage}
              className={cn('absolute', open ? 'touch-pan-y' : 'touch-none', noCallout, compact ? 'inset-x-0 top-0 h-[100cqh]' : 'top-[calc(var(--edge-t)+3.75rem)] right-[calc(var(--pane-r,0px)+1.5rem)] bottom-[calc(var(--bar-b)+3.75rem)] left-[calc(var(--pane-l,0px)+1.5rem)]')}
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
                    {!flat && <MenuSeparator />}
                  </>
                )}
              {!flat && (
                <>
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
                <FaceUnknown /> {tr('common.unknown-person')}
              </MenuItem>
              <MenuItem onClick={() => menuAt && markUnnamed(m, user, false, menuAt.x, menuAt.y)}>
                <SquareDashed /> {tr('photoViewer.unknown-thing')}
              </MenuItem>
                </>
              )}
              </>
            )}
          </MenuGroup>
          <MenuHelp id={flat ? 'paper' : 'faces'} />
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
              <StepsPlace level={2} gone={!!edit} off={phase === 'leaving'} onBack={() => void close()} />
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
                <button title={tr('common.turn-left')} aria-label={tr('common.turn-left')} onClick={() => (open && showInfo(false), turn(-90))}>
                  <RotateCcwSquare />
                </button>
              )}
            </GlassGroup>
          </div>
        </>
      ) : (
        <div className={cn('pointer-events-none absolute inset-x-0 top-(--edge-t) z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2 pr-[calc(var(--pane-r,0px)+var(--edge-r))] pl-[calc(var(--pane-l,0px)+var(--edge-l))]', chrome, !hidden && '[&>*]:pointer-events-auto')}>
          <StepsPlace level={2} gone={!!edit} onBack={() => void close()} />
          <div className="pointer-events-none flex min-w-0 items-center gap-2 [&>*]:pointer-events-auto">
            {takenAt(m) && (
              <GlassGroup className="h-(--ctl) min-w-0 shrink flex-col justify-center px-4 text-center text-sm leading-tight font-medium whitespace-nowrap">
                {dayWords(takenAt(m), true)}
                {clock(takenAt(m)) && <span className="text-2xs leading-tight font-normal text-muted-foreground">{clock(takenAt(m))}</span>}
              </GlassGroup>
            )}
            {paperSwitch}
          </div>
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

      {compact && paperSwitch && (
        <div data-fades className="pointer-events-none absolute top-[calc(var(--safe-t)+4rem)] left-1/2 z-10 -translate-x-1/2">
          <div className={cn(chrome, !hidden && 'pointer-events-auto')}>{paperSwitch}</div>
        </div>
      )}
      {here.fit && !flat && !m.deletedAt && (
        <div data-fades className={cn('pointer-events-none absolute left-1/2 z-10 -translate-x-1/2', compact ? 'top-[calc(var(--safe-t)+4rem)]' : 'top-[calc(var(--edge-t)+3.25rem)]')}>
          <span className={chrome}>
            <HerePill {...here} className={cn(!hidden && 'pointer-events-auto')} />
          </span>
        </div>
      )}

      {list.length > 1 && (
        <div data-fades={compact || undefined} className={cn('absolute z-10', compact ? 'inset-x-0 bottom-[calc(var(--bar-b)+3.9rem)] h-9' : 'right-(--pane-r) bottom-(--bar-b) left-(--pane-l) h-11')}>
          <div className={cn('absolute inset-0', fade, (adding || !!edit) && 'pointer-events-none')}>
            <ViewerStrip list={list} idx={idx} go={go} {...(compact ? SMALL : LARGE)} />
          </div>
        </div>
      )}
    </div>
  )
}

/** All of the photo, or only the sheet of paper on it; it stays like that for the next ones. */
function PaperSwitch({ waiting, className }: { waiting: boolean; className?: string }) {
  const { paperView, set } = useUi()
  return (
    <Segmented
      glass
      fit
      label={tr('common.view-label')}
      value={paperView ? 'sheet' : 'photo'}
      options={[{ value: 'photo', label: tr('common.photo') }, { value: 'sheet', label: <>{waiting && <Loader className="size-4 animate-spin" />} {tr('common.document')}</> }]}
      onChange={(v) => set({ paperView: v === 'sheet' })}
      className={cn('p-1', className)}
      itemClass="gap-1.5 px-4!"
    />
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
