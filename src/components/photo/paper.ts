import { useEffect, useRef, useState } from 'react'
import type { Media, TextPart } from '@/model/media'
import { useMediaTexts } from '@/model/mediaText'
import { cachedPaper, paperOpen, paperSrc, placePaper } from '@/model/paper'
import { onPaper, type Paper } from '@/model/paperFit'
import { useUi } from '@/state/ui'
import { useMarks } from './marks'

/* The sheet of paper on an open photo: only that is shown, flat and clean, until somebody wants to see the photo. */

/** Whether the sheet is to be seen, and its picture once that is there. While something is marked on the photo, all of it is needed. */
export function usePaper(m: Media, now = true): { on: boolean; src?: string; paper?: Paper } {
  const wanted = useUi((u) => u.paperView), busy = useMarks((s) => now && (s.commenting || !!s.edit || !!s.adding))
  const { paper } = m.props, on = wanted && !busy && !!paper && !m.deletedAt
  const known = on ? cachedPaper(m) : undefined, [, again] = useState('')
  // changed by hand: the one before stays until the new one is drawn
  const last = useRef<{ id: string; src: string; paper: Paper } | undefined>(undefined)
  useEffect(() => {
    if (known && paper) last.current = { id: m.id, src: known, paper }
  })
  const key = paper && JSON.stringify(paper)
  useEffect(() => {
    if (!on || known) return
    let alive = true
    void paperSrc(m).then((src) => alive && src && again(src), (err) => console.error('paper', err))
    return () => void (alive = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, !!known, m.id, m.ready, key, m.props.edits?.turn])
  // eslint-disable-next-line react-hooks/refs
  const before = last.current
  return !on ? { on } : known ? { on, src: known, paper } : before?.id === m.id ? { on, src: before.src, paper: before.paper } : { on }
}

/** An open photo nobody looked at yet is looked at right away; `by`: whoever looks at it. */
export function useFindPaper(m: Media, by: string, now: boolean) {
  const texts = useMediaTexts(), open = now && m.ready && !m.deletedAt && paperOpen(m)
  useEffect(() => {
    if (!open) return
    // not while one only pages past it
    const timer = setTimeout(() => void placePaper(m, by), 700)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, m.id, texts])
}

/** The lines of a photo where they are on the sheet; those beside it have no place. */
export function linesOnPaper(lines: Pick<TextPart, 'text' | 'at' | 'tilt'>[], paper: Paper, photo: number): Pick<TextPart, 'text' | 'at' | 'tilt'>[] {
  const flat = onPaper(paper)
  return lines.map((l) => {
    if (!l.at || !flat) return { text: l.text }
    const [x, y, w, h] = l.at, [degrees, long, high] = l.tilt ?? [0, w, h], a = (degrees * Math.PI) / 180, cx = x + w / 2, cy = y + h / 2
    const mid = flat([cx, cy]), end = flat([cx + (Math.cos(a) * long) / 2, cy + ((Math.sin(a) * long) / 2) * photo]), foot = flat([cx - (Math.sin(a) * high) / 2 / photo, cy + (Math.cos(a) * high) / 2])
    if (mid.some((v) => v < 0 || v > 1)) return { text: l.text }
    const dx = end[0] - mid[0], dy = (end[1] - mid[1]) / paper.ratio, W = 200 * Math.hypot(dx, dy), H = 200 * Math.hypot((foot[0] - mid[0]) * paper.ratio, foot[1] - mid[1])
    return { text: l.text, at: [mid[0] * 100 - W / 2, mid[1] * 100 - H / 2, W, H], tilt: [(Math.atan2(dy, dx) * 180) / Math.PI, W, H] }
  })
}
