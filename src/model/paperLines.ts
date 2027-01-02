import type { Media, TextPart } from './media'
import { wholeOf, type Whole } from './paper'
import { onPaper, type Paper } from './paperFit'
import { linesOn } from './photoLook'

/* What is written on a sheet of paper, and where: in percent of the sheet as it is shown, flat (paper.ts). */

type Placed = Pick<TextPart, 'text' | 'at' | 'tilt'>

/** The lines of a photo where they are on the sheet; those beside it have no place. */
export function linesOnPaper(lines: Placed[], paper: Paper, photo: number): Placed[] {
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

/** The lines of all photos of a sheet where they are on all of it. What several of them show counts once: the one that was read best. */
export function linesOnWhole({ ratio, parts }: Whole): Placed[] {
  const all = parts.flatMap(({ m, piece: { corners, bend, box: [l, t, r, b] } }) => {
    const w = r - l, h = b - t
    return linesOnPaper(linesOn(m), { corners, bend, ratio: (ratio * w) / h }, m.w && m.h ? m.w / m.h : 1).flatMap((x): (Placed & { mid: [number, number]; near: number })[] => {
      if (!x.at || !x.tilt) return []
      const [u, v, W, H] = x.at, mid: [number, number] = [l * 100 + (u + W / 2) * w, t * 100 + (v + H / 2) * h], [a, long, high] = x.tilt, size: [number, number] = [long * w, high * h]
      // cut off at the edge of a photo it was read wrong
      const near = Math.min(v, 100 - v - H, u + 2, 102 - u - W)
      return [{ text: x.text, at: [mid[0] - size[0] / 2, mid[1] - size[1] / 2, ...size], tilt: [a, ...size], mid, near }]
    })
  })
  const good = (x: (typeof all)[number]) => (x.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) + Math.min(3, x.near), kept: typeof all = []
  for (const x of all.sort((a, b) => good(b) - good(a))) {
    const [X, Y, W, H] = x.at!
    if (kept.every(({ at }) => { const [x1, y1, w1, h1] = at!, over = Math.min(X + W, x1 + w1) - Math.max(X, x1); return Math.abs(Y + H / 2 - y1 - h1 / 2) > 0.5 * Math.min(H, h1) || over < 0.3 * Math.min(W, w1) })) kept.push(x)
  }
  return kept.sort((a, b) => (Math.abs(a.mid[1] - b.mid[1]) < a.at![3] / 2 ? a.mid[0] - b.mid[0] : a.mid[1] - b.mid[1])).map(({ text, at, tilt }) => ({ text, at, tilt }))
}

/** What is written on the sheet a photo shows, or shows a part of. */
export function paperLines(m: Media): Placed[] {
  const whole = wholeOf(m), { paper } = m.props
  return whole ? linesOnWhole(whole) : paper ? linesOnPaper(linesOn(m), paper, m.w && m.h ? m.w / m.h : 1).filter((l) => l.at) : linesOn(m)
}
