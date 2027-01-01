import { currentSelection, useUi } from '@/state/ui'

/**
 * Where a photo flies out of when it opens, and back into when it closes: whatever shows it small
 * (the grid, a marker on the map, a strip) carries data-media="<id>".
 */
export type Origin = { x: number; y: number; w: number; h: number; rotate: number; radius: number; /** width and colour of its frame */ border?: number; color?: string }

export const tileOf = (id: string) => {
  // phone: what a sheet covers is not seen; what is in it comes first
  const sheet = [...document.querySelectorAll<HTMLElement>('[data-page-sheet]:not([data-ending-style], [data-copy] *)')].at(-1), edge = sheet?.getBoundingClientRect().top ?? Infinity
  // of a stack only the one on top is there
  const seen = [...document.querySelectorAll<HTMLElement>(`[data-media="${CSS.escape(id)}"]`), ...document.querySelectorAll<HTMLElement>(`[data-stack~="${CSS.escape(id)}"]`)].filter((el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && (!sheet || sheet.contains(el) || r.top + r.height / 2 < edge)
  })
  return seen.find((el) => sheet?.contains(el)) ?? seen[0]
}

/** Its place on the screen without the turn it may have; null when it is not to be seen. */
export function originOf(id: string, el: HTMLElement | undefined = tileOf(id)): Origin | null {
  if (!el) return null
  const r = el.getBoundingClientRect(), m = new DOMMatrix(turnOf(el))
  const rotate = Math.atan2(m.b, m.a), scale = Math.hypot(m.a, m.b) || 1
  const w = el.offsetWidth * scale, h = el.offsetHeight * scale
  const css = getComputedStyle(el)
  return { border: parseFloat(css.borderTopWidth) * scale || 0, color: css.borderTopColor, x: r.left + r.width / 2 - w / 2, y: r.top + r.height / 2 - h / 2, w, h, rotate: (rotate * 180) / Math.PI, radius: (parseFloat(css.borderTopLeftRadius) || 0) * scale }
}
/** All turns and scales up to the edge of what is moved as a whole. */
function turnOf(el: HTMLElement) {
  let m = new DOMMatrix()
  for (let x: HTMLElement | null = el; x && x !== document.body; x = x.parentElement) {
    const t = getComputedStyle(x).transform
    if (t !== 'none') {
      const own = new DOMMatrix(t)
      own.e = own.f = 0
      m = own.multiply(m)
    }
    // tailwind writes them as properties of their own
    const { rotate, scale } = getComputedStyle(x)
    if (rotate !== 'none') m = new DOMMatrix().rotate(parseFloat(rotate)).multiply(m)
    if (scale !== 'none') m = new DOMMatrix().scale(parseFloat(scale)).multiply(m)
    if (x.dataset.mediaRoot !== undefined) break
  }
  return m.toString()
}

let origin: { id: string; at: Origin | null } | null = null
/** Where the photo that is opening comes from (asked once). */
export function takeOrigin(id: string) {
  const o = origin?.id === id ? origin.at : null
  origin = null
  return o
}

let second: { id: string; at: number } | null = null
/** Where the video that is opening starts (asked once). */
export function takeSecond(id: string) {
  const at = second?.id === id ? second.at : undefined
  if (at !== undefined) second = null
  return at
}

/** Shows a photo or file big, over the view that is open; back leads there. `list`: what to page through (default: what the photos view shows). `at`: a second in a video. */
export function showPhoto(id: string, { list = null, from, at }: { list?: string[] | null; from?: HTMLElement; at?: number } = {}) {
  second = at === undefined ? null : { id, at }
  origin = { id, at: originOf(id, from) }
  useUi.getState().show(id, list)
}

/** Another one takes the place of the open photo, no step further; without one only the panel changes. */
export function switchPhoto(id: string) {
  const ui = useUi.getState()
  if (ui.openPhoto) ui.set({ openPhoto: id })
  if (currentSelection(ui.history).kind === 'photo') ui.replace({ kind: 'photo', id })
}

/** The view underneath scrolls a photo into view, so that it can fly back to its place. */
let reveal: ((id: string) => void) | null = null
export const setReveal = (f: typeof reveal) => void (reveal = f)
export const revealPhoto = (id: string) => reveal?.(id)
