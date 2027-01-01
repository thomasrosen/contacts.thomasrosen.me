import { locale, tr } from '@/i18n'
import type { Shown } from '@/model/mediaMany'
import { mediaOf } from '@/model/mediaStore'
import { cachedMediaSrc, mediaSrc } from '@/model/mediaPictures'
import { underStyle } from './lying'

/* Photos as little prints: on the big map (mapThings.ts) and on the maps of a journey (JourneySheet.tsx). */

export function countEl(n: number) {
  const el = document.createElement('span')
  el.className = 'map-count'
  el.textContent = n.toLocaleString(locale)
  return el
}

/** The short side of a print, and how much longer the other one can be. */
const SIDE = 64, LONGEST = 1.75

/** Always the same choice for the same photo. */
export function pick<T>(options: T[], id: string, salt: number): T {
  let n = salt
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) >>> 0
  return options[(Math.imul(n, 2654435761) >>> 0) % options.length]
}

/** Photos that show their long side differ little in size: the short side is always the same. */
function sizeOf(m: Shown, side: number) {
  const long = Math.max(m.w || 4, m.h || 3), short = Math.min(m.w || 4, m.h || 3), longer = Math.round(side * Math.min(LONGEST, long / short))
  return (m.h || 3) > (m.w || 4) ? { w: side, h: longer } : { w: longer, h: side }
}

function print(m: Shown, below: boolean, side: number, chosen: boolean) {
  const img = document.createElement('img')
  const { w, h } = sizeOf(m, side)
  img.className = 'map-print' + (chosen ? ' is-selected' : '')
  img.alt = ''
  img.draggable = false
  if (!below) img.dataset.media = m.id
  img.style.cssText = `width:${w}px;height:${h}px;--turn:${pick([-12, -6, -3], m.id, 7)}deg;--size:${pick([0.9, 1], m.id, 11)}`
  // an older one comes a moment later: whoever drew it draws it anew then
  const entry = mediaOf(m.id), known = entry && cachedMediaSrc(entry, 400)
  if (known) img.src = known
  else if (entry) void mediaSrc(entry, 400).then((src) => src && (img.src = src))
  return img
}

/** One photo, or a stack of them (newest first). `chosen`: which of them are marked, each by itself. */
export function printsEl(list: Shown[], count: number, onClick: (img: HTMLElement) => void, side = SIDE, chosen: (m: Shown) => boolean = () => false) {
  const top = list[0]
  const el = document.createElement('div')
  el.className = 'map-photo'
  el.dataset.mediaRoot = ''
  const lift = document.createElement('button')
  lift.className = 'map-photo-lift'
  lift.title = count > 1 ? tr('prints.n-photos', { count: count.toLocaleString(locale), n: count }) : mediaOf(top.id)?.props.title || tr('common.photo-open')
  lift.style.setProperty('--turn', `${pick([-12, -6, -3, 3, 6, 12], top.id, 3)}deg`)
  lift.style.setProperty('--size', String(pick([0.9, 1, 1.1], top.id, 5)))
  // two more look out from under the newest
  list.slice(1, 3).forEach((m, i) => {
    const under = print(m, true, side, chosen(m))
    under.classList.add('is-under')
    for (const [name, value] of Object.entries(underStyle(top.id, i))) under.style.setProperty(name, value)
    lift.prepend(under)
  })
  const img = print(top, false, side, chosen(top))
  lift.appendChild(img)
  if (count > 1) lift.appendChild(countEl(count))
  lift.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick(img)
  })
  el.appendChild(lift)
  return el
}
