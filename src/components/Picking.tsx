import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '@/context'
import { markdownOf } from '@/lib/markdownOf'
import { cn } from '@/lib/utils'
import { setOf, touches, type Box } from '@/model/picks'
import { useUi } from '@/state/ui'
import { Choosing } from './Choosing'
import { openMenuFor, personMenuBusy } from './PersonActions'
import { areaOf, hitBox, pickAt, picksIn, picksOf, picksShown, seenOf, TEXT, WHOLE_TEXT } from './picks'

/*
 * Choosing everywhere: a rectangle drawn with the mouse, ⌘ or Ctrl with a click, and ⌘A or Ctrl+A for the part of the window
 * the pointer is in. Alt with a click opens the menu a right click or a long press does; on the map Alt with a drag turns it (`data-alt-drag`). Where a drag begins decides: in a text only that text is marked, anywhere else only whole things are chosen.
 */

/** So far the mouse moves before it draws, in px. */
const SLOP = 6
/** So close to the edge it scrolls on, in px. */
const EDGE = 44
/** So long ⌘ or Ctrl is held before the frame shows, in ms: a quick shortcut does not make it flash. */
const HOLD = 140

type Press = { area: HTMLElement; scroller: HTMLElement; /** where it began, in what is scrolled */ from: { x: number; y: number }; at: { x: number; y: number }; had: string[]; before: string[]; moved: boolean; /** where everything was that came into sight, also what a long list has taken off the page again */ seen: Map<string, { box: Box; picks: string[] }>; frame: number }

/** Where a click with ⌘ or Alt means the text. */
const WRITTEN = 'input,textarea,[contenteditable=true],[data-doc-text],.textLayer'
/** Texts that are only together what is open. */
const PIECES = '.textLayer,.select-text'
const CONTROLS = 'input,textarea,select,video,audio,[role=slider],[role=separator],[draggable=true],[data-no-pick],[data-picks-own]'
/** Whether a drag here is free: nothing on the way up moves, sizes or swipes something with it. */
function isFree(el: Element, area: HTMLElement) {
  if (el.closest(CONTROLS)) return false
  for (let x: Element | null = el; x && x !== area; x = x.parentElement) {
    const { touchAction, cursor } = getComputedStyle(x)
    if (!['auto', 'manipulation'].includes(touchAction) || /grab|resize|move/.test(cursor)) return false
  }
  return true
}
function scrollerOf(el: Element, area: HTMLElement) {
  for (let x: Element | null = el; x && x !== area; x = x.parentElement) if (x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x as HTMLElement
  return area
}
const swallow = (e: Event) => (e.preventDefault(), e.stopPropagation())

/** Marks a whole text; an editor does it itself, also for what it has not drawn (TextEditor.tsx). */
function markText(el: HTMLElement) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.select()
  if (el.dispatchEvent(new CustomEvent('mark-all', { bubbles: true, cancelable: true }))) getSelection()?.selectAllChildren(el)
}
/** The field that is written in, unless it is empty. */
function writtenIn() {
  const el = document.activeElement
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value ? el : undefined
  return el instanceof HTMLElement && el.isContentEditable ? el : undefined
}

export function Picking() {
  const app = useApp(), { picked } = app
  const latest = useRef(app)
  useEffect(() => void (latest.current = app))
  const [drawing, setDrawing] = useState(false), rect = useRef<HTMLDivElement>(null)
  const [frame, setFrame] = useState<Box & { on: boolean; card: boolean }>()

  // what is chosen looks like it, also what a long list only now puts on the page
  useEffect(() => {
    const chosen = setOf(picked)
    const mark = () => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-pick],button[data-media]')) {
        const all = picksOf(el), on = all.length > 0 && all.every((p) => chosen.has(p))
        if (on !== el.hasAttribute('data-picked')) el.toggleAttribute('data-picked', on)
      }
    }
    mark()
    if (!picked.length) return
    const watch = new MutationObserver(mark)
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-pick', 'data-media'] })
    return () => watch.disconnect()
  }, [picked])

  useEffect(() => {
    const root = document.documentElement
    /** where the mouse is, or where a finger last was */
    let pointer: { x: number; y: number } | undefined, byMouse = true
    let press: Press | undefined, ended = 0

    // ---- the rectangle
    const inside = (p: Press, { x, y }: { x: number; y: number }) => {
      const r = p.scroller.getBoundingClientRect()
      return { x: x - r.left + p.scroller.scrollLeft, y: y - r.top + p.scroller.scrollTop }
    }
    const draw = (p: Press) => {
      const to = inside(p, p.at), box: Box = { l: Math.min(p.from.x, to.x), t: Math.min(p.from.y, to.y), r: Math.max(p.from.x, to.x), b: Math.max(p.from.y, to.y) }
      const r = p.scroller.getBoundingClientRect(), dx = r.left - p.scroller.scrollLeft, dy = r.top - p.scroller.scrollTop
      for (const el of picksShown(p.area)) {
        const h = hitBox(el), at = { l: h.l - dx, t: h.t - dy, r: h.r - dx, b: h.b - dy }, picks = picksOf(el)
        p.seen.set(`${picks[0]} ${Math.round(at.l)} ${Math.round(at.t)}`, { box: at, picks })
      }
      const next = [...new Set([...p.had, ...[...p.seen.values()].filter((s) => touches(s.box, box)).flatMap((s) => s.picks)])], now = useUi.getState().picked
      if (next.length !== now.length || next.some((x) => !setOf(now).has(x))) latest.current.setPicked(next)
      const seen = seenOf(p.area), l = Math.max(seen.l, box.l + dx), t = Math.max(seen.t, box.t + dy)
      if (rect.current) Object.assign(rect.current.style, { display: 'block', left: `${l}px`, top: `${t}px`, width: `${Math.max(0, Math.min(seen.r, box.r + dx) - l)}px`, height: `${Math.max(0, Math.min(seen.b, box.b + dy) - t)}px` })
    }
    const step = () => {
      const p = press
      if (!p?.moved) return
      const seen = seenOf(p.area), by = p.at.y < seen.t + EDGE ? p.at.y - seen.t - EDGE : p.at.y > seen.b - EDGE ? p.at.y - seen.b + EDGE : 0
      if (by) p.scroller.scrollTop += Math.max(-24, Math.min(24, by / 3))
      draw(p)
      p.frame = requestAnimationFrame(step)
    }
    const finish = () => {
      const p = press
      press = undefined
      if (!p?.moved) return
      cancelAnimationFrame(p.frame)
      delete root.dataset.marking
      setDrawing(false)
      return p
    }
    const onDown = (e: PointerEvent) => {
      byAlt = e.pointerType === 'mouse' && e.button === 0 && e.altKey && !personMenuBusy() && isThing(e.target as Element)
      byCtrl = e.pointerType === 'mouse' && e.button === 0 && e.ctrlKey && !e.altKey
      turned = false
      from = { x: e.clientX, y: e.clientY }
      // nothing below takes it for a click or the begin of a drag; the map turns with one
      drags = !!(e.target as Element).closest('[data-alt-drag]')
      if (byAlt) return drags ? undefined : e.stopPropagation()
      pointer = { x: e.clientX, y: e.clientY }
      byMouse = e.pointerType === 'mouse'
      finish()
      ended = 0
      ctrlDone = false
      // the text that was marked before is one like all others again
      if (root.dataset.marking === 'text') {
        delete root.dataset.marking
        document.querySelector('[data-marked-text]')?.removeAttribute('data-marked-text')
      }
      const el = e.target as Element, area = areaOf(el)
      if (!byMouse || e.button !== 0 || personMenuBusy()) return
      const text = el.closest<HTMLElement>(WHOLE_TEXT) ?? el.closest<HTMLElement>(TEXT)
      if (text) {
        // it stays in there, however far the mouse goes
        text.setAttribute('data-marked-text', '')
        root.dataset.marking = 'text'
        return
      }
      if (!area || area.dataset.picks === 'file' || !isFree(el, area)) return
      const scroller = scrollerOf(el, area), r = scroller.getBoundingClientRect()
      // its scroll bar
      if (e.clientX > r.left + scroller.clientLeft + scroller.clientWidth) return
      const { picked } = useUi.getState(), at = { x: e.clientX, y: e.clientY }
      press = { area, scroller, from: at, at, had: e.shiftKey || e.metaKey || e.ctrlKey ? picked : [], before: picked, moved: false, seen: new Map(), frame: 0 }
      press.from = inside(press, at)
      if (!writtenIn()) getSelection()?.removeAllRanges()
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY }
      if (framed) (e.metaKey || e.ctrlKey ? showFrame : hideFrame)()
      if (byAlt && drags && Math.hypot(e.clientX - from.x, e.clientY - from.y) >= SLOP) [byAlt, turned] = [false, true]
      const p = press
      if (!p) return
      const begins = !p.moved
      if (begins && Math.hypot(e.clientX - p.at.x, e.clientY - p.at.y) < SLOP) return
      p.at = { x: e.clientX, y: e.clientY }
      if (!begins) return
      p.moved = true
      root.dataset.marking = 'things'
      setDrawing(true)
      p.frame = requestAnimationFrame(step)
    }
    const onUp = (e: PointerEvent) => {
      const p = press
      if (p?.moved) draw(p)
      if (!finish()) return
      // the click that ends it opens nothing; what is chosen gets its menu where the mouse was let go
      ended = Date.now()
      const { picked } = useUi.getState()
      if (picked.length) openMenuFor(picked, e.clientX, e.clientY)
    }
    const giveUp = () => {
      const p = finish()
      if (p) latest.current.setPicked(p.before)
    }
    // nothing else begins with this drag: no marked words, no picture that is pulled out of the page
    const onStart = (e: Event) => press && e.preventDefault()

    // ---- clicks
    /** This press is one with Alt on something, or one with Ctrl: a Mac makes a right click of that. */
    let byAlt = false, byCtrl = false
    /** Where it began, whether a drag with Alt does something there, and whether it was one: then its end is no click. */
    let from = { x: 0, y: 0 }, drags = false, turned = false
    /** Something that can be chosen; a drawing knows by itself what is there. */
    const isThing = (el: Element) => {
      const own = el.closest('[data-picks-own]')
      if (own) return !!el.closest('canvas,[data-person],.map-pin,.map-needle,.map-photo,.map-sheet')
      const pick = pickAt(el)
      return !!pick && picksOf(pick).length > 0 && !el.closest(`${WRITTEN},[aria-haspopup]`)
    }
    const again = (type: string, e: MouseEvent) => e.target!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, detail: 1, clientX: e.clientX, clientY: e.clientY, ctrlKey: type === 'click', button: type === 'click' ? 0 : 2 }))
    const onMenu = (e: MouseEvent) => {
      if (press && !press.moved) press = undefined
      if (!e.isTrusted || !byCtrl || !isThing(e.target as Element)) return
      byCtrl = false
      swallow(e)
      // the graph goes by when the mouse is let go
      if ((e.target as Element).closest('canvas') && !(e.target as Element).closest('.maplibregl-map')) return
      again('click', e)
      // where the browser sends one of its own, too
      ctrlDone = true
    }
    let ctrlDone = false
    const onClick = (e: MouseEvent) => {
      if (Date.now() - ended < 300) return void ((ended = 0), swallow(e))
      if (e.isTrusted && ctrlDone) return void ((ctrlDone = false), swallow(e))
      if (e.isTrusted && turned) return void ((turned = false), swallow(e))
      if (e.isTrusted && byAlt) {
        byAlt = false
        swallow(e)
        return void again('contextmenu', e)
      }
      const el = e.target as Element, area = areaOf(el), where = area?.dataset.picks
      if (!area || where === 'file' || !byMouse || !e.detail || personMenuBusy() || el.closest('[data-picks-own]')) return
      const { togglePick, clickGround } = latest.current, pick = pickAt(el), picks = pick ? picksOf(pick) : []
      if (e.metaKey || e.ctrlKey) {
        // another website opens in a new tab, as everywhere
        if (!picks.length || !isThing(el) || el.closest('a[href^=http]')) return
        swallow(e)
        return togglePick(picks)
      }
      // as in a file manager a plain click ends the choice; what is done in the panel is done with it
      if (where === 'panel' || !useUi.getState().picked.length) return
      if (picks.length) useUi.getState().set({ picked: [] })
      else if (!el.closest('button,a,label,[role=button],[role=link],input,textarea,select')) clickGround()
    }

    // ---- all of it
    /** What ⌘A is about right now: a text, or a part of the window. */
    const aim = (): { text?: HTMLElement; area?: HTMLElement } => {
      const text = writtenIn()
      if (text) return { text }
      const under = pointer ? document.elementsFromPoint(pointer.x, pointer.y) : [], top = under[0]
      const window = top?.closest('[role=dialog],[role=menu]')
      if (window && !areaOf(top)) return { text: top.closest<HTMLElement>('.select-text') ?? undefined }
      const el = under.find((x) => areaOf(x)), area = areaOf(el) ?? document.querySelector<HTMLElement>('[data-picks=page]') ?? document.querySelector<HTMLElement>('[data-picks=view]') ?? undefined
      return { area, text: el?.closest<HTMLElement>(WHOLE_TEXT) ?? undefined }
    }
    const chooseAll = () => {
      const { text, area } = aim()
      if (text) return markText(text)
      if (!area) return
      const all = area.dataset.picks === 'file' ? [] : picksIn(area)
      if (!all.length) {
        const whole = area.querySelector<HTMLElement>(WHOLE_TEXT), pieces = whole ? [] : [...area.querySelectorAll(PIECES)]
        if (whole) return markText(whole)
        // the pages of a PDF, the cells of a table
        if (pieces.length) getSelection()?.setBaseAndExtent(pieces[0], 0, pieces.at(-1)!, pieces.at(-1)!.childNodes.length)
        return
      }
      getSelection()?.removeAllRanges()
      latest.current.setPicked(all)
    }

    // ---- the frame around what it is about
    let framed = false, about: HTMLElement | undefined, has = false, hold: ReturnType<typeof setTimeout> | undefined
    const showFrame = () => {
      const { area } = aim()
      if (area !== about) [about, has] = [area, !!area && ((area.dataset.picks !== 'file' && picksIn(area).length > 0) || !!area.querySelector(`${WHOLE_TEXT},${PIECES}`))]
      if (!area || !has) return hideFrame(true)
      framed = true
      const box = seenOf(area), card = ['list', 'panel'].includes(area.dataset.picks!)
      setFrame((f) => (f?.on && f.l === box.l && f.t === box.t && f.r === box.r && f.b === box.b ? f : { ...box, card, on: true }))
    }
    const hideFrame = (stay = false) => {
      clearTimeout(hold)
      if (!stay) about = undefined
      framed = stay
      setFrame((f) => (f?.on ? { ...f, on: false } : f))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Meta' || e.key === 'Control') {
        if (e.repeat) return
        clearTimeout(hold)
        hold = setTimeout(showFrame, HOLD)
        return
      }
      if (e.key === 'Escape' && press?.moved) return swallow(e), giveUp()
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        swallow(e)
        return chooseAll()
      }
      if (!framed) clearTimeout(hold)
    }
    const onKeyUp = (e: KeyboardEvent) => (e.key === 'Meta' || e.key === 'Control') && hideFrame()
    const onAway = () => (hideFrame(), giveUp())

    /** A text is copied as it is written: as Markdown, with whom it means. An editor does so itself. */
    const onCopy = (e: ClipboardEvent) => {
      const sel = getSelection(), at = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : undefined
      const el = at && (at.commonAncestorContainer instanceof Element ? at.commonAncestorContainer : at.commonAncestorContainer.parentElement)
      if (e.defaultPrevented || !e.clipboardData || !el?.closest('.select-text,[data-doc-text]') || el.closest('.cm-editor,.textLayer,[contenteditable=true],pre,code')) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', markdownOf(at!.cloneContents()).replace(/\n{3,}/g, '\n\n').trim())
    }

    const ac = new AbortController(), first = { capture: true, signal: ac.signal }
    window.addEventListener('pointerdown', onDown, first)
    document.addEventListener('pointermove', onMove, first)
    document.addEventListener('pointerup', onUp, first)
    document.addEventListener('pointercancel', giveUp, first)
    window.addEventListener('contextmenu', onMenu, first)
    // what goes with a press with Alt that opens the menu
    for (const type of ['pointerup', 'mousedown', 'mouseup'] as const) window.addEventListener(type, (e) => byAlt && !drags && e.stopPropagation(), first)
    document.addEventListener('selectstart', onStart, first)
    document.addEventListener('dragstart', onStart, first)
    window.addEventListener('click', onClick, first)
    window.addEventListener('keydown', onKey, first)
    window.addEventListener('keyup', onKeyUp, first)
    window.addEventListener('blur', onAway, { signal: ac.signal })
    document.addEventListener('copy', onCopy, { signal: ac.signal })
    return () => {
      ac.abort()
      clearTimeout(hold)
      finish()
      delete root.dataset.marking
    }
  }, [])

  return createPortal(
    <>
      {drawing && <Choosing ref={rect} className="fixed z-50" />}
      {frame && <AreaFrame box={frame} card={frame.card} on={frame.on} />}
    </>,
    document.body,
  )
}

/** So far inside the edge the dashed line runs, in px. */
const INSET = 6
/** A dashed line around the part of the window ⌘A chooses in: the opposite of the colours below it, so it shows on everything. Its corners have the same middle as the round buttons in them: 0.75rem from the edge, 3rem high, in a `card` (list and panel) 2.75rem. */
export function AreaFrame({ box: { l, t, r, b }, card, on }: { box: Box; card?: boolean; on: boolean }) {
  return (
    <div
      aria-hidden
      data-slot="area-frame"
      data-on={on || undefined}
      className={cn('pointer-events-none fixed z-50 border-2 border-dashed border-white mix-blend-difference transition-opacity duration-150 motion-reduce:transition-none starting:opacity-0', on ? 'opacity-100' : 'opacity-0')}
      style={{ borderRadius: `calc(${card ? 0.75 + 1.375 : 0.75 + 1.5}rem - ${INSET}px)`, left: l + INSET, top: t + INSET, width: Math.max(0, r - l - 2 * INSET), height: Math.max(0, b - t - 2 * INSET) }}
    />
  )
}
