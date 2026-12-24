import { Check, UserRoundX, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { findFaces, openFaces, suggestion } from '@/model/faces'
import { isPicture, roundShape, type Media, type MediaLink, type Shape } from '@/model/media'
import { linkMedia, patchMedia } from '@/model/mediaStore'
import { getThing, kindOf, resolveWho, uid } from '@/model/ops'
import { KIND } from '@/model/schema'
import { dropSpot, isUnnamed, nameSpot } from '@/model/unnamed'
import { PersonPicker } from '../PersonPicker'
import { createNamed, TAG_KINDS, thingTitle, type TagKind } from './things'

/*
 * Who and what is where in the open photo: circles for people, rectangles for organisations and
 * places, dashed circles for faces nobody is connected with. The panel next to the photo and the
 * photo itself light up together.
 */

type Marks = {
  /** the connection (or "face:<n>") the pointer is on, in the photo or in the list */
  hot: string
  /** the connection whose spot is being changed */
  edit: string
  /** somebody is being chosen for this spot */
  adding: { kind: TagKind; shape: Shape; key: number; /** marked already, without a name */ link?: MediaLink; /** found by the device: its number */ face?: number } | null
}
const NOTHING: Marks = { hot: '', edit: '', adding: null }
export const useMarks = create<Marks>(() => NOTHING)
export const setMarks = (m: Partial<Marks>) => useMarks.setState(m)
export const clearMarks = () => useMarks.setState(NOTHING)

export const isPersonLink = (doc: ReturnType<typeof useApp>['doc'], l: MediaLink) => kindOf(getThing(doc, resolveWho(doc, l.thing))) === KIND.person

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const flatOf = (m: Media) => (m.h && m.w ? m.h / m.w : 0.75)
/** A new spot around a point (both in percent), as it fits the kind. */
export function spotAt(m: Media, kind: string, x: number, y: number): Shape {
  if (kind === KIND.person) {
    // a face under the pointer: exactly that one
    const flat = flatOf(m)
    const face = (m.props.faces ?? []).find((f) => !f.off && Math.hypot(f.x - x, (f.y - y) * flat) < f.r)
    return face ? { t: 'circle', x: face.x, y: face.y, r: face.r } : { t: 'circle', x, y, r: flat < 1 ? 8 : 12 }
  }
  const w = 26, h = clamp(16 / flatOf(m), 8, 40)
  return { t: 'rect', x: clamp(x - w / 2, 0, 100 - w), y: clamp(y - h / 2, 0, 100 - h), w, h }
}
/** Starts choosing the spot of somebody who is connected already. */
export function editSpot(m: Media, by: string, l: MediaLink, person: boolean) {
  if (!l.shape) {
    const [free] = person ? openFaces(m) : []
    linkMedia(m.id, by, { ...l, shape: free ? { t: 'circle', x: free.face.x, y: free.face.y, r: free.face.r } : spotAt(m, person ? KIND.person : KIND.org, 50, 50) })
  }
  setMarks({ edit: l.id, hot: '', adding: null })
}
/** Asks who or what is at a spot that has no name yet. */
export const nameLink = (l: MediaLink) => setMarks({ hot: '', edit: '', adding: { kind: l.shape!.t === 'circle' ? KIND.person : KIND.org, shape: l.shape!, key: Date.now(), link: l } })
/** Somebody or something is there, whoever it is. */
export function markUnnamed(m: Media, by: string, person: boolean, x: number, y: number) {
  const link = { id: uid(), thing: '', shape: spotAt(m, person ? KIND.person : KIND.org, x, y) }
  linkMedia(m.id, by, link)
  setMarks({ adding: null, hot: '', edit: link.id })
}
/** The suggested person is on that face, or is not. */
export function answerFace(m: Media, by: string, l: MediaLink, index: number, yes: boolean) {
  const { x, y, r } = m.props.faces![index]
  if (yes) linkMedia(m.id, by, { ...l, shape: { t: 'circle', x, y, r } })
  else patchMedia(m.id, { by, props: { faces: m.props.faces!.map((f, i) => (i === index ? { ...f, no: true } : f)) } })
}

const place = (s: Shape): React.CSSProperties =>
  s.t === 'circle'
    ? { left: `${s.x}%`, top: `${s.y}%`, width: `${s.r * 2}%`, aspectRatio: '1', borderRadius: '50%', transform: 'translate(-50%,-50%)' }
    : { left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%`, borderRadius: 'calc(8px / var(--z, 1))' }

/** Over the photo, moves and grows with it (`--z`: how far it is zoomed in; lines and names keep their size). */
export function MarksLayer({ m, show }: { m: Media; show: boolean }) {
  const { doc, user, clickThing, select } = useApp()
  const { hot, edit, adding } = useMarks()
  const layer = useRef<HTMLDivElement>(null)
  // looked for once, when somebody looks at who is in the picture
  const wanted = show && isPicture(m) && !m.props.faces && (m.preview === 'ok' || m.preview === 'self') && !m.deletedAt
  useEffect(() => {
    if (!wanted) return
    let alive = true
    // not while one only pages past it
    const timer = setTimeout(() => {
      void findFaces(m).then((faces) => {
        if (alive && faces) patchMedia(m.id, { by: user, props: { faces } })
      })
    }, 700)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, m.id])
  const maybe = suggestion(m, (l) => isPersonLink(doc, l))
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0">
      {openFaces(m).map(({ face, i }) => {
        const asked = maybe?.i === i
        const on = show || hot === `face:${i}`
        if (face.no && !on) return null
        return (
          <button
            key={`f${i}`}
            className={cn('group/face absolute transition-opacity duration-200', on ? 'pointer-events-auto opacity-100' : 'opacity-0')}
            style={place(face)}
            title={asked ? undefined : 'Person hinzufügen'}
            onPointerEnter={() => setMarks({ hot: `face:${i}` })}
            onPointerLeave={() => setMarks({ hot: '' })}
            onClick={(e) => {
              e.stopPropagation()
              if (asked) answerFace(m, user, maybe.link, i, true)
              else setMarks({ adding: { kind: KIND.person, shape: { t: 'circle', x: face.x, y: face.y, r: face.r }, key: Date.now(), face: i } })
            }}
          >
            <svg className="absolute inset-0 size-full overflow-visible" aria-hidden>
              <circle cx="50%" cy="50%" r="50%" fill="none" stroke="rgb(0 0 0 / 0.25)" style={{ strokeWidth: 'calc(3.5px / var(--z, 1))' }} />
              <circle cx="50%" cy="50%" r="50%" fill="none" className={asked ? 'stroke-blue-500' : 'stroke-white'} strokeLinecap="round" style={{ strokeWidth: 'calc(2px / var(--z, 1))', strokeDasharray: 'calc(5px / var(--z, 1)) calc(5px / var(--z, 1))' }} />
            </svg>
            {asked && <Name className="bg-blue-600 text-white">{thingTitle(doc, resolveWho(doc, maybe.link.thing))}?</Name>}
          </button>
        )
      })}
      {m.links.map((l) => {
        if (!l.shape) return null
        const id = resolveWho(doc, l.thing)
        const name = isUnnamed(l) ? 'Unbenannt' : thingTitle(doc, id)
        if (edit === l.id) return <Editing key={l.id} m={m} l={l} name={name} layer={layer} />
        if (adding?.link?.id === l.id) return null
        const lit = hot === l.id
        return (
          <button
            key={l.id}
            data-mark={l.id}
            className={cn('pointer-events-auto absolute transition-[opacity,box-shadow] duration-200', show || lit ? 'opacity-100' : 'opacity-0')}
            style={{ ...place(l.shape), boxShadow: `0 0 0 calc(${lit ? 4 : 2}px / var(--z, 1)) ${lit ? '#3b82f6' : '#fff'}, 0 0 calc(10px / var(--z, 1)) calc(2px / var(--z, 1)) rgb(0 0 0 / 0.35)` }}
            aria-label={name}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setMarks({ hot: l.id })}
            onPointerLeave={() => setMarks({ hot: '' })}
            onClick={(e) => {
              // a tap on somebody who is not marked now is a tap on the picture
              if (!show && !lit) return
              e.stopPropagation()
              if (isUnnamed(l)) nameLink(l)
              else if (kindOf(getThing(doc, id)) === KIND.place) select({ kind: 'place', id })
              else clickThing(id, false)
            }}
          >
            <Name className={lit ? 'z-1 bg-blue-600 text-white' : 'bg-background/95 text-foreground'}>{name}</Name>
          </button>
        )
      })}
      {adding && <Adding key={adding.key} m={m} adding={adding} />}
    </div>
  )
}

const Name = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <span className="pointer-events-none absolute top-full left-1/2 flex w-0 justify-center" style={{ transform: 'scale(calc(1 / var(--z, 1)))', transformOrigin: 'top center' }}>
    <span className={cn('mt-1.5 max-w-48 shrink-0 truncate rounded-full px-2.5 py-1 text-xs leading-4 font-medium shadow-md', className)}>{children}</span>
  </span>
)

/** Choosing who is at a spot. */
function Adding({ m, adding: { kind, shape, link, face } }: { m: Media; adding: NonNullable<Marks['adding']> }) {
  const { doc, user } = useApp()
  const take = (thing: string) => {
    const id = nameSpot(doc, m, user, { shape, link }, thing)
    // a found face fits, everything else is put right by hand
    const exact = !!link || shape.t === 'circle' && (m.props.faces ?? []).some((f) => f.x === shape.x && f.y === shape.y)
    setMarks({ adding: null, edit: exact ? '' : id })
  }
  return (
    <div className="absolute" style={{ ...place(shape), boxShadow: '0 0 0 calc(2px / var(--z, 1)) #3b82f6, 0 0 0 calc(4px / var(--z, 1)) rgb(255 255 255 / 0.7)' }}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-0 [&>button]:size-full">
        <PersonPicker
          label={TAG_KINDS.find((k) => k.kind === kind)!.add}
          kinds={[kind]}
          exclude={m.links.filter((l) => l.shape && l.thing).map((l) => resolveWho(doc, l.thing))}
          defaultOpen
          onPick={take}
          onCreate={(name) => take(createNamed(doc, user, kind, name))}
          onClose={() => setTimeout(() => setMarks({ adding: null }))}
          action={
            link || face !== undefined
              ? {
                  label: face === undefined ? 'Markierung entfernen' : 'Kein Gesicht',
                  icon: face === undefined ? <X /> : <UserRoundX />,
                  run: () => {
                    dropSpot(m, user, { link, face })
                    setMarks({ adding: null, hot: '' })
                  },
                }
              : undefined
          }
        />
      </div>
    </div>
  )
}

/** A spot that is moved by dragging it and made bigger at its corner. */
function Editing({ m, l, name, layer }: { m: Media; l: MediaLink; name: string; layer: React.RefObject<HTMLDivElement | null> }) {
  const { user } = useApp()
  const [draft, setDraft] = useState<Shape>(l.shape!)
  const start = (e: ReactPointer, resize: boolean) => {
    e.stopPropagation()
    e.preventDefault()
    const box = layer.current!.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }, was = draft
    let now = was
    const move = (ev: PointerEvent) => {
      const dx = ((ev.clientX - from.x) / box.width) * 100, dy = ((ev.clientY - from.y) / box.height) * 100
      if (was.t === 'circle') {
        // the corner of the handle stays under the finger: it sits at 45°
        const grow = (((ev.clientX - from.x + (ev.clientY - from.y)) / 2 / Math.SQRT1_2) / box.width) * 100
        now = resize ? { ...was, r: clamp(was.r + grow, 1, 50) } : { ...was, x: clamp(was.x + dx, 0, 100), y: clamp(was.y + dy, 0, 100) }
      } else {
        now = resize
          ? { ...was, w: clamp(was.w + dx, 2, 100 - was.x), h: clamp(was.h + dy, 2, 100 - was.y) }
          : { ...was, x: clamp(was.x + dx, 0, 100 - was.w), y: clamp(was.y + dy, 0, 100 - was.h) }
      }
      setDraft(now)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (now !== was) linkMedia(m.id, user, { ...l, shape: roundShape(now) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return (
    <div
      data-editing
      className="pointer-events-auto absolute z-2 cursor-move touch-none"
      style={{ ...place(draft), boxShadow: '0 0 0 calc(3px / var(--z, 1)) #3b82f6, 0 0 0 200vmax rgb(0 0 0 / 0.35)' }}
      onPointerDown={(e) => start(e, false)}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        className="absolute flex size-0 cursor-nwse-resize items-center justify-center"
        style={{ ...(draft.t === 'circle' ? { left: '85.4%', top: '85.4%' } : { left: '100%', top: '100%' }), transform: 'scale(calc(1 / var(--z, 1)))' }}
        onPointerDown={(e) => start(e, true)}
      >
        {/* easy to hit with a finger */}
        <span className="flex size-11 shrink-0 items-center justify-center">
          <span className="size-4 rounded-full border-2 border-white bg-blue-600 shadow" />
        </span>
      </span>
      <span className="absolute bottom-full left-1/2 flex w-0 justify-center" style={{ transform: 'scale(calc(1 / var(--z, 1)))', transformOrigin: 'bottom center' }}>
        <button className="mb-2 flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-blue-600 pr-3 pl-3.5 text-sm font-medium whitespace-nowrap text-white shadow-lg" onPointerDown={(e) => e.stopPropagation()} onClick={() => setMarks({ edit: '' })}>
          {name} <Check className="size-4" />
        </button>
      </span>
    </div>
  )
}
