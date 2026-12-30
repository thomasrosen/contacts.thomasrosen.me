import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { Check, UserX, X } from '@/components/icons'
import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { facesOpen, lookForFaces, openFaces } from '@/model/faces'
import { canMatch, describeFaces, unseen, usePrintsVersion } from '@/model/faceMatch'
import { circleOf, hasPicture, isVideo, roundShape, sameMoment, turnOf, type Media, type MediaLink, type Moment, type Shape, areasOfFile } from '@/model/media'
import { linkMedia, mediaOf } from '@/model/mediaStore'
import { getThing, kindOf, resolveWho, uid } from '@/model/ops'
import { KIND } from '@/model/schema'
import { selectionOf } from '@/state/ui'
import { likelyOn } from '@/model/whoOnIt'
import { dropSpot, isUnnamed, nameSpot, placedOn } from '@/model/unnamed'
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
  /** the next tap says where a comment is */
  commenting: boolean
  /** fingers mark the text in the picture instead of moving it (PictureText.tsx) */
  reading: boolean
}
const NOTHING: Marks = { hot: '', edit: '', adding: null, commenting: false, reading: false }
export const useMarks = create<Marks>(() => NOTHING)
export const setMarks = (m: Partial<Marks>) => useMarks.setState(m)
export const clearMarks = () => useMarks.setState(NOTHING)

/** The picture of the open video that is shown now: new spots belong to it. */
let moment: Moment = {}
export const setMoment = (m: Moment) => void (moment = m)

export const isPersonLink = (doc: ReturnType<typeof useApp>['doc'], l: MediaLink) => kindOf(getThing(doc, resolveWho(doc, l.thing))) === KIND.person

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const flatOf = (m: Media) => (m.h && m.w ? m.h / m.w : 0.75)
/** A new spot around a point (both in percent), as it fits the kind. */
export function spotAt(m: Media, kind: string, x: number, y: number): Shape {
  if (kind === KIND.person) {
    // a face under the pointer: exactly that one
    const flat = flatOf(m)
    const face = (m.props.faces ?? []).find((f) => !f.off && sameMoment(f, moment) && Math.hypot(f.x - x, (f.y - y) * flat) < f.r)
    return face ? circleOf(face) : { t: 'circle', x, y, r: flat < 1 ? 8 : 12, ...moment }
  }
  const w = 26, h = clamp(16 / flatOf(m), 8, 40)
  return { t: 'rect', x: clamp(x - w / 2, 0, 100 - w), y: clamp(y - h / 2, 0, 100 - h), w, h, ...moment }
}
/** Starts choosing the spot of somebody who is connected already. */
export function editSpot(m: Media, by: string, l: MediaLink, person: boolean) {
  if (!l.shape) {
    // only where there is no choice; with several faces the right one is tapped
    const free = person ? openFaces(m) : []
    linkMedia(m.id, by, { ...l, shape: free.length === 1 ? circleOf(free[0].face) : spotAt(m, person ? KIND.person : KIND.org, 50, 50) })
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

const place = (s: Shape): React.CSSProperties =>
  s.t === 'circle'
    ? { left: `${s.x}%`, top: `${s.y}%`, width: `${s.r * 2}%`, aspectRatio: '1', borderRadius: '50%', transform: 'translate(-50%,-50%)' }
    : { left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%`, borderRadius: '8px' }

/** Over the photo, moves and grows with it; lines and names keep their size. */
export function MarksLayer({ m, show, at }: { m: Media; show: boolean; /** video: only what is on this picture of it */ at?: number }) {
  const { doc, user, clickThing, select } = useApp()
  const { hot, edit, adding } = useMarks()
  const layer = useRef<HTMLDivElement>(null)
  // looked for once, when somebody looks at who is in the picture
  const wanted = show && hasPicture(m) && !isVideo(m) && (facesOpen(m) || (canMatch() && unseen(m).length > 0)) && (m.preview === 'ok' || m.preview === 'self') && !m.deletedAt
  useEffect(() => {
    if (!wanted) return
    // not while one only pages past it
    const timer = setTimeout(async () => {
      if (facesOpen(m) && !(await lookForFaces(m, user))) return
      if (canMatch()) void describeFaces(mediaOf(m.id) ?? m)
    }, 700)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, m.id, turnOf(m)])
  /** a person whose circle is being moved */
  const edited = m.links.find((l) => l.id === edit && l.shape?.t === 'circle')
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0">
      {openFaces(m).map(({ face, i }) => {
        if (!sameMoment(face, { at })) return null
        const on = show || hot === `face:${i}`
        return (
          <button
            key={`f${i}`}
            className={cn('group/face absolute transition-opacity duration-200', on ? 'pointer-events-auto opacity-100' : 'opacity-0')}
            style={place(face)}
            title={edited ? undefined : tr('common.person-add')}
            onPointerEnter={() => setMarks({ hot: `face:${i}` })}
            onPointerLeave={() => setMarks({ hot: '' })}
            onClick={(e) => {
              e.stopPropagation()
              // somebody is being put somewhere: here
              if (edited) linkMedia(m.id, user, { ...edited, shape: circleOf(face) })
              else setMarks({ adding: { kind: KIND.person, shape: circleOf(face), key: Date.now(), face: i } })
            }}
          >
            <svg className="absolute inset-0 size-full overflow-visible" aria-hidden>
              <circle cx="50%" cy="50%" r="50%" fill="none" stroke="rgb(0 0 0 / 0.25)" style={{ strokeWidth: '3.5px' }} />
              <circle cx="50%" cy="50%" r="50%" fill="none" className="stroke-white" strokeLinecap="round" style={{ strokeWidth: '2px', strokeDasharray: '5px 5px' }} />
            </svg>
          </button>
        )
      })}
      {m.links.map((l) => {
        if (!l.shape || !sameMoment(l.shape, { at })) return null
        const id = resolveWho(doc, l.thing)
        const name = isUnnamed(l) ? tr('common.unnamed') : thingTitle(doc, id)
        if (edit === l.id) return <Editing key={`${l.id}${JSON.stringify(l.shape)}`} m={m} l={l} name={name} layer={layer} />
        if (adding?.link?.id === l.id) return null
        const lit = hot === l.id
        return (
          <button
            key={l.id}
            data-mark={l.id}
            className={cn('pointer-events-auto absolute transition-[opacity,box-shadow] duration-200', show || lit ? 'opacity-100' : 'opacity-0')}
            style={{ ...place(l.shape), boxShadow: `0 0 0 ${lit ? 4 : 2}px ${lit ? '#3b82f6' : '#fff'}, 0 0 10px 2px rgb(0 0 0 / 0.35)` }}
            aria-label={name}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setMarks({ hot: l.id })}
            onPointerLeave={() => setMarks({ hot: '' })}
            onClick={(e) => {
              // a tap on somebody who is not marked now is a tap on the picture
              if (!show && !lit) return
              e.stopPropagation()
              if (isUnnamed(l)) nameLink(l)
              else if (isPersonLink(doc, l) || kindOf(getThing(doc, id)) === KIND.org) clickThing(id, false)
              else select(selectionOf(kindOf(getThing(doc, id)), id))
            }}
          >
            <Name className={lit ? 'z-1 bg-blue-600 text-white' : 'bg-background/95 text-foreground'}>{name}</Name>
          </button>
        )
      })}
      {adding && sameMoment(adding.shape, { at }) && <Adding key={adding.key} m={m} adding={adding} />}
    </div>
  )
}

const Name = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <span className="pointer-events-none absolute top-full left-1/2 flex w-0 justify-center">
    <span className={cn('mt-1.5 max-w-48 shrink-0 truncate rounded-full px-2.5 py-1 text-xs leading-4 font-medium shadow-md', className)}>{children}</span>
  </span>
)

/** Choosing who is at a spot. */
function Adding({ m, adding: { kind, shape, link, face } }: { m: Media; adding: NonNullable<Marks['adding']> }) {
  const { doc, user } = useApp()
  // whom the face looks like may only be known a moment later
  usePrintsVersion()
  const take = (thing: string) => {
    const id = nameSpot(doc, m, user, { shape, link }, thing)
    // a found face fits, everything else is put right by hand
    const exact = !!link || shape.t === 'circle' && (m.props.faces ?? []).some((f) => f.x === shape.x && f.y === shape.y && sameMoment(f, shape))
    setMarks({ adding: null, edit: exact ? '' : id })
  }
  return (
    <div className="absolute" style={{ ...place(shape), boxShadow: '0 0 0 2px #3b82f6, 0 0 0 4px rgb(255 255 255 / 0.7)' }}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-0 [&>button]:size-full">
        <PersonPicker
          label={TAG_KINDS.find((k) => k.kind === kind)!.add}
          kinds={[kind]}
          exclude={placedOn(doc, m)}
          first={() => likelyOn(doc, m, kind, shape)}
          defaultOpen
          onPick={take}
          onCreate={(name) => take(createNamed(doc, user, kind, name, areasOfFile(m)))}
          onClose={() => setTimeout(() => setMarks({ adding: null }))}
          action={
            link || face !== undefined
              ? {
                  label: face === undefined ? tr('photoMarks.remove') : tr('common.no-face'),
                  icon: face === undefined ? <X /> : <UserX />,
                  run: () => {
                    dropSpot(m, user, { link, shape })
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
      style={{ ...place(draft), boxShadow: '0 0 0 3px #3b82f6, 0 0 0 200vmax rgb(0 0 0 / 0.35)' }}
      onPointerDown={(e) => start(e, false)}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        className="absolute flex size-0 cursor-nwse-resize items-center justify-center"
        style={draft.t === 'circle' ? { left: '85.4%', top: '85.4%' } : { left: '100%', top: '100%' }}
        onPointerDown={(e) => start(e, true)}
      >
        {/* easy to hit with a finger */}
        <span className="flex size-11 shrink-0 items-center justify-center">
          <span className="size-4 rounded-full border-2 border-white bg-blue-600 shadow" />
        </span>
      </span>
      <span className="absolute bottom-full left-1/2 flex w-0 justify-center">
        <GlassButton tint="blue" className="mb-2 h-9 cursor-pointer gap-1.5 pr-3 pl-3.5 text-sm font-medium whitespace-nowrap" onPointerDown={(e) => e.stopPropagation()} onClick={() => setMarks({ edit: '' })}>
          {name} <Check className="size-4" />
        </GlassButton>
      </span>
    </div>
  )
}
