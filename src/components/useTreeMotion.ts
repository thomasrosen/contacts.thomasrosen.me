import { useLayoutEffect, useRef, type RefObject } from 'react'
import { pathData, type Point, type TreeLayout, type TreePath } from '@/model/familyTree'

/*
 * When the family tree changes, everyone moves to their new place and the lines go with them, so
 * one can see who went where. React renders the new places; this puts people and lines back to
 * where they were and moves them there, directly in the page (no rendering per frame).
 *
 * Moved are elements with data-move="<id>" (translate) and paths with data-line="<id>".
 */

const DURATION = 650
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

type Line = Pick<TreePath, 'pts' | 'arc'>
type State = { family: string; at: Map<string, Point>; lines: Map<string, Line> }

export const placeOf = (x: number, y: number) => `translate(${x}px, ${y}px)`

function stateOf(l: TreeLayout): State {
  const at = new Map<string, Point>()
  for (const n of l.nodes.values()) at.set('person:' + n.id, [n.x, n.y])
  for (const t of l.texts) at.set('text:' + t.id, [t.x, t.y])
  for (const p of l.plus) at.set('plus:' + p.id, [p.x, p.y])
  return { family: l.family.id, at, lines: new Map(l.paths.map((p) => [p.id, { pts: p.pts, arc: p.arc }])) }
}

function between(a: Line, b: Line, t: number): Line {
  if (a.arc && b.arc) return { arc: b.arc.map((v, i) => mix(a.arc![i], v, t)) }
  if (!a.pts || !b.pts) return b
  // a line that now has more (or fewer) corners: the missing ones start at its end
  const n = Math.max(a.pts.length, b.pts.length)
  const at = (pts: Point[], i: number) => pts[Math.min(i, pts.length - 1)]
  return { pts: Array.from({ length: n }, (_, i): Point => [mix(at(a.pts!, i)[0], at(b.pts!, i)[0], t), mix(at(a.pts!, i)[1], at(b.pts!, i)[1], t)]) }
}
const sameLine = (a: Line, b: Line) => pathData(a) === pathData(b)

/** `more`: lines drawn on top of those of the layout (the way between chosen people). */
export function useTreeMotion(ref: RefObject<HTMLElement | null>, layout: TreeLayout | null, more?: TreePath[]) {
  /** what is on the screen right now, also in the middle of a move */
  const now = useRef<State | null>(null)
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !layout) {
      now.current = null
      return
    }
    const to = stateOf(layout), from = now.current
    for (const p of more ?? []) to.lines.set(p.id, p)
    now.current = to
    const known = from && [...to.at.keys()].some((k) => k.startsWith('person:') && from.at.has(k))
    if (!known || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const moves: { el: HTMLElement; id: string; a: Point; b: Point }[] = []
    const draws: { els: SVGPathElement[]; id: string; a: Line; b: Line }[] = []
    const fresh: Element[] = []
    for (const el of root.querySelectorAll<HTMLElement>('[data-move]')) {
      const id = el.dataset.move!, b = to.at.get(id), a = from.at.get(id)
      if (!b) continue
      if (!a) fresh.push(el)
      else if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 0.5) moves.push({ el, id, a, b })
    }
    const lines = new Map<string, SVGPathElement[]>()
    for (const el of root.querySelectorAll<SVGPathElement>('[data-line]')) lines.set(el.dataset.line!, [...(lines.get(el.dataset.line!) ?? []), el])
    for (const [id, els] of lines) {
      const b = to.lines.get(id), a = from.lines.get(id)
      if (!b) continue
      if (!a || !a.arc !== !b.arc) fresh.push(...els)
      else if (!sameLine(a, b)) draws.push({ els, id, a, b })
    }
    // whoever is new appears once the others have made room
    const delay = moves.length || draws.length ? DURATION - 200 : 0
    for (const el of fresh) el.animate([{ opacity: 0, offset: 0 }], { duration: 250, delay, fill: 'backwards' })
    if (!moves.length && !draws.length) return
    const shown: State = { family: to.family, at: new Map(to.at), lines: new Map(to.lines) }
    now.current = shown
    const draw = (t: number) => {
      for (const { el, id, a, b } of moves) {
        const p: Point = [mix(a[0], b[0], t), mix(a[1], b[1], t)]
        shown.at.set(id, p)
        el.style.transform = placeOf(...p)
      }
      for (const { els, id, a, b } of draws) {
        const l = t < 1 ? between(a, b, t) : b
        shown.lines.set(id, l)
        const d = pathData(l)
        for (const el of els) el.setAttribute('d', d)
      }
    }
    draw(0)
    let frame = 0, start = 0
    const tick = (time: number) => {
      start ||= time
      const t = Math.min(1, (time - start) / DURATION)
      draw(ease(t))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [ref, layout, more])
}
