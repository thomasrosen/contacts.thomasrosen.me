import { useEffect, useMemo, type ReactNode } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { isPicture, type Media, type TextPart } from '@/model/media'
import { textNow, textsVersion, useMediaTexts } from '@/model/mediaText'
import { savesData } from '@/model/newHere'
import { readPicture, type Line } from '@/model/ocr'
import type { Shown } from '@/model/paper'
import { linesOnPaper, linesOnWhole } from '@/model/paperLines'
import { linesOn, readText, textOld } from '@/model/photoLook'
import { inLine, pieces, useFound, useOpenFound } from '../doc/Found'
import { nameOf } from '../facts/marks'
import { useMarks } from './marks'

/*
 * What is written in a picture lies over it, invisible and exactly there, so that it can be marked and
 * copied like any other text. With a mouse always; with fingers, which also move the picture, after a tap
 * on the button for it (`reading`, marks.tsx).
 */

let pen: CanvasRenderingContext2D | null | undefined
const widths = new Map<string, number>()
/** How wide a text is, in heights of its letters. */
function wide(text: string) {
  let w = widths.get(text)
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')
    if (pen) pen.font = '100px sans-serif'
    if (widths.size > 5000) widths.clear()
    widths.set(text, (w = (pen?.measureText(text).width ?? 0) / 100 || 1))
  }
  return w
}
/** The letters are so much smaller than the room of their line. */
const LETTERS = 0.8

/** Fills its box, which is as big as the picture, and grows with it. `ratio`: its width by its height. `lit`: the text can be seen. */
export function PictureText({ lines, ratio, on = true, lit, names }: { lines: Pick<TextPart, 'text' | 'at' | 'tilt'>[]; ratio: number; on?: boolean; lit?: boolean; /** what its lines say, with what they name to tap on */ names?: (line: number, text: string) => ReactNode }) {
  return (
    <div data-doc-text data-lit={lit || undefined} className="group/words [container-type:size] pointer-events-none absolute inset-0 overflow-hidden font-[sans-serif] text-transparent">
      {lines.map(({ text, at, tilt }, i) => {
        if (!at) return null
        const [degrees, w, h] = tilt ?? [0, at[2], at[3]]
        return (
          <span
            key={i}
            data-words
            // the room beside it also takes hold of it
            dir="auto"
            className={cn('absolute block w-max origin-center rounded-[0.15em] bg-clip-content px-[0.4em] whitespace-pre', on && 'pointer-events-auto cursor-text touch-none select-text [-webkit-touch-callout:default]', lit && 'bg-[#0a84ff]/25')}
            style={{ left: `${at[0] + at[2] / 2}%`, top: `${at[1] + at[3] / 2}%`, fontSize: `${h * LETTERS}cqh`, lineHeight: `${h}cqh`, transform: `translate(-50%,-50%) rotate(${degrees}deg) scaleX(${(w * ratio) / (wide(text) * h * LETTERS)})` }}
            // fingers mark it instead of opening the menu of the picture
            onTouchStart={(e) => e.stopPropagation()}
            onContextMenu={(e) => (e.nativeEvent as PointerEvent).pointerType === 'touch' && e.stopPropagation()}
          >
            {/* copied together, each stays a line of its own */}
            {names?.(i, text) ?? text}
            {'\n'}
          </span>
        )
      })}
    </div>
  )
}

/** Fingers move the picture: for them the text has a button. */
export const withFingers = (compact: boolean) => compact || !matchMedia('(hover: hover) and (pointer: fine)').matches

/** What can be read on the picture a video was stopped at. */
const useStill = create<{ id: string; at: number; lines: Line[] }>(() => ({ id: '', at: 0, lines: [] }))
const NONE: TextPart[] = []
/** What is written on the open picture; `at`: where a video is stopped. */
export function useWords(m: Media, at?: number): Pick<TextPart, 'text' | 'at' | 'tilt'>[] {
  const texts = useMediaTexts(), still = useStill()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const own = useMemo(() => linesOn(m), [m, texts])
  return isPicture(m) ? own : still.id === m.id && (at === undefined || still.at === at) ? still.lines : NONE
}

/** Over the open photo. Read here where nobody did yet, or not as well. */
export function PhotoText({ m, ratio, compact, paper }: { m: Media; ratio: number; compact: boolean; /** only this sheet of it is shown, or all of the one it is a part of */ paper?: Shown }) {
  useMediaTexts()
  const lines = useWords(m), busy = useMarks((s) => s.commenting || !!s.edit || !!s.adding), reading = useMarks((s) => s.reading), names = useNames(m, lines)
  const old = !m.deletedAt && (m.preview === 'ok' || m.preview === 'self') && textOld(m)
  useEffect(() => {
    if (!old || savesData()) return
    // not while one only pages past it
    const timer = setTimeout(() => void readText(m), 700)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [old, m.id])
  const whole = paper?.whole, flat = paper?.paper, version = textsVersion()
  const shown = useMemo(
    () => (whole ? linesOnWhole(whole) : flat ? linesOnPaper(lines, flat, m.w && m.h ? m.w / m.h : 1) : lines),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, whole, flat, m.w, m.h, version],
  )
  return <PictureText lines={shown} ratio={ratio} on={!busy && (reading || !withFingers(compact))} lit={reading} names={whole ? undefined : names} />
}
/** Who and what the lines on a picture name: a tap on it opens it, dragging over it still marks the text. */
function useNames(m: Media, lines: Pick<TextPart, 'text' | 'at' | 'tilt'>[]) {
  const { doc } = useApp(), found = useFound(m), open = useOpenFound(m)
  const starts = useMemo(() => {
    const at = new Map<unknown, number>()
    let from = 0
    for (const p of textNow(m.id)?.parts ?? []) {
      at.set(p, from)
      from += p.text.length + 1
    }
    return lines.map((l) => at.get(l) ?? -1)
  }, [m.id, lines])
  return (line: number, text: string) => {
    if (starts[line] < 0) return text
    return pieces(text, inLine(found, starts[line], text), (f, words, key) => {
      const go = open(f)
      return go ? (
        <span key={key} data-found role="link" title={f.ids.map((id) => nameOf(doc, id)).join(', ') || words} className="cursor-pointer rounded-[0.15em] group-hover/words:shadow-[inset_0_-0.08em_#0a84ff] group-data-lit/words:shadow-[inset_0_-0.08em_#0a84ff] hover:bg-[#0a84ff]/30" onClick={(e) => getSelection()?.isCollapsed !== false && (e.stopPropagation(), go())}>
          {words}
        </span>
      ) : words
    })
  }
}

/** Over a video that is stopped: this one picture is read, exactly as it is. */
export function StillText({ m, at, video, ratio, compact }: { m: Media; at: number; video: React.RefObject<HTMLVideoElement | null>; ratio: number; compact: boolean }) {
  const lines = useWords(m, at), busy = useMarks((s) => s.commenting || !!s.edit || !!s.adding), reading = useMarks((s) => s.reading)
  useEffect(() => {
    if (savesData()) return
    let on = true
    const timer = setTimeout(async () => {
      const el = video.current
      if (!el || el.seeking || !el.videoWidth) return
      const picture = await createImageBitmap(el)
      try {
        const lines = await readPicture(picture)
        if (on) useStill.setState({ id: m.id, at, lines })
      } finally {
        picture.close()
      }
    }, 400)
    return () => {
      on = false
      clearTimeout(timer)
      useStill.setState({ id: '', lines: [] })
    }
  }, [m.id, at, video])
  return <PictureText lines={lines} ratio={ratio} on={!busy && (reading || !withFingers(compact))} lit={reading} />
}
