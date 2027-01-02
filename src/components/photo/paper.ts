import { useEffect, useRef, useState } from 'react'
import { turnOf, type Media } from '@/model/media'
import { bringMedia, useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { cachedPaper, paperOpen, paperShown, placePaper, wholeOf, type Shown } from '@/model/paper'
import { useUi } from '@/state/ui'
import { useMarks } from './marks'

/* The sheet of paper on an open photo: only that is shown, flat and clean, until somebody wants to see the photo. */

/** Whether the sheet is to be seen, and its picture once that is there. While something is marked on the photo, all of it is needed. */
export function usePaper(m: Media, now = true): { on: boolean; shown?: Shown } {
  useMediaVersion()
  const wanted = useUi((u) => u.paperView), busy = useMarks((s) => now && (s.commenting || !!s.edit || !!s.adding))
  const whole = wholeOf(m), { paper } = m.props, on = wanted && !busy && (!!paper || !!whole) && !m.deletedAt
  const known = on ? cachedPaper(m) : undefined, [made, setMade] = useState<{ key: string; shown: Shown }>()
  const key = JSON.stringify([m.id, paper, whole?.parts.map(({ m, piece }) => [m.id, turnOf(m), piece]), turnOf(m)]), shownNow = known ?? (on && made?.key === key ? made.shown : undefined)
  // changed by hand: the one before stays until the new one is drawn
  const last = useRef<{ id: string; shown: Shown } | undefined>(undefined)
  useEffect(() => {
    if (shownNow) last.current = { id: m.id, shown: shownNow }
  })
  // the other photos of the sheet may not be in memory
  const others = m.props.piece?.all.join(' ') ?? ''
  useEffect(() => {
    if (others) void bringMedia(others.split(' ')).catch(() => {})
  }, [others])
  useEffect(() => {
    if (!on || known) return
    let alive = true
    void paperShown(m).then((shown) => alive && shown && setMade({ key, shown }), (err) => console.error('paper', err))
    return () => void (alive = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, !!known, m.ready, key])
  // eslint-disable-next-line react-hooks/refs
  const before = last.current
  return !on ? { on } : { on, shown: shownNow ?? (before?.id === m.id ? before.shown : undefined) }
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
