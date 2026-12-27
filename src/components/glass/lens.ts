import { useLayoutEffect, useState, type RefObject } from 'react'

/*
 * How glass bends what is behind it. Near its rim the picture is pulled in from further inside, right
 * at the rim so far that it stands mirrored there, as with the buttons of iOS. A small picture says for
 * every point how far (red: sideways, green: up and down, middle grey: not at all), an SVG filter does it.
 */

/** Only Chromium runs an SVG filter over what lies behind an element. The others claim to
 * (CSS.supports) and then draw nothing, not even the blur, so they are not asked.
 * WebKit: bugs.webkit.org/show_bug.cgi?id=245510, Firefox: bugzilla.mozilla.org/show_bug.cgi?id=1961378 */
export const bends = 'userAgentData' in navigator && (navigator.userAgentData as { brands: { brand: string }[] }).brands.some((b) => b.brand === 'Chromium')

/** The most points a map gets; larger glass has a coarser one, which nobody sees. */
const MOST = 250_000
/** So wide is the bent rim at most, in px, and that share of the shorter side. */
const RIM = 17, SHARE = 0.4
/** How far the picture moves at the very rim, measured in widths of the rim. */
const REACH = 1.25

export type Lens = { map: string; /** the middle without the rim, softly running out: a mask */ middle: string; width: number; height: number; /** the furthest way, both directions together */ scale: number }

const kept = new Map<string, Lens>()

/** The map for a rounded box. */
function lensOf(width: number, height: number, round: number): Lens {
  const key = [width, height, round].join()
  const before = kept.get(key)
  if (before) return before
  const k = Math.min(1, Math.sqrt(MOST / (width * height)))
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k))
  const radius = Math.min(round, width / 2, height / 2), rim = Math.min(RIM, Math.min(width, height) * SHARE)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const paper = canvas.getContext('2d')!, picture = paper.createImageData(w, h), { data } = picture
  const soft = paper.createImageData(w, h)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      // from the middle of the rounding of the nearest corner
      const px = (x + 0.5) / k - width / 2, py = (y + 0.5) / k - height / 2
      const cx = Math.abs(px) - (width / 2 - radius), cy = Math.abs(py) - (height / 2 - radius)
      const corner = cx > 0 && cy > 0, far = corner ? Math.hypot(cx, cy) : Math.max(cx, cy)
      const near = Math.max(0, 1 - Math.max(0, radius - far) / rim) ** 2
      const outX = corner ? cx / far : cx > cy ? 1 : 0, outY = corner ? cy / far : cx > cy ? 0 : 1
      data[i] = 127.5 - 127.5 * near * outX * Math.sign(px)
      data[i + 1] = 127.5 - 127.5 * near * outY * Math.sign(py)
      data[i + 2] = 127.5
      data[i + 3] = 255
      soft.data[i + 3] = 255 * (1 - near)
    }
  paper.putImageData(picture, 0, 0)
  const map = canvas.toDataURL()
  paper.putImageData(soft, 0, 0)
  const lens = { map, middle: canvas.toDataURL(), width, height, scale: 2 * REACH * rim }
  if (kept.size > 60) kept.delete(kept.keys().next().value!)
  kept.set(key, lens)
  return lens
}

/** The lens that fits an element, made anew when its size changes (being scaled is no change). `wanted`: where browsers can bend with it. */
export function useLens(ref: RefObject<HTMLElement | null>, wanted = bends): Lens | undefined {
  const [lens, setLens] = useState<Lens>()
  useLayoutEffect(() => {
    const el = ref.current
    if (!wanted || !el) return
    let last = true
    const fit = () => {
      const width = el.offsetWidth, height = el.offsetHeight
      if (!width || !height) return
      const next = lensOf(width, height, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0)
      // the filter would move everything as long as it has no map
      const picture = new Image()
      picture.src = next.map
      void picture.decode().then(() => last && setLens(next), () => {})
    }
    fit()
    const seen = new ResizeObserver(fit)
    seen.observe(el)
    return () => {
      last = false
      seen.disconnect()
    }
  }, [ref, wanted])
  return lens
}
