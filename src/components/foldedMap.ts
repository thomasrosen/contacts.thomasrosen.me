import { tr } from '@/i18n'
import { straight } from '@/model/sheetDraw'
import type { Laid } from '@/model/sheetLaid'
import { ICON, knownStraight, straightSrc } from './sheetPicture'

/*
 * A picture of a map as a small folded paper map: straight, with its folds, only the middle to be
 * seen. Under the mouse it opens a little (index.css). How it unfolds on the map: mapSheets.ts.
 */

/** How big a folded one is once it has opened a little; before, it is this much smaller and looked at closer. */
const SPREAD = 104
export const FOLDED = { w: 0.56, h: 0.8 }, CLOSER = 1.35
export function openSize(l: Laid) {
  const { w, h } = straight(l.fit), r = Math.sqrt(Math.min(1.8, Math.max(0.56, w / h)))
  return { w: Math.round(SPREAD * r), h: Math.round(SPREAD / r) }
}
const show = (img: HTMLImageElement, l: Laid, size: number) => {
  const known = knownStraight(l, size)
  if (known) img.src = known
  else void straightSrc(l, size).then((src) => src && (img.src = src))
}
/** The map and the folds over it. */
export function paper(l: Laid, size = ICON) {
  const img = document.createElement('img'), folds = document.createElement('span')
  img.alt = ''
  img.draggable = false
  show(img, l, size)
  folds.className = 'map-folds'
  return [img, folds]
}

/** A folded map to click on. */
export function foldEl(l: Laid, onClick: (el: HTMLElement) => void) {
  const el = document.createElement('div'), fold = document.createElement('button'), { w, h } = openSize(l)
  el.className = 'map-sheet'
  el.dataset.sheet = l.m.id
  el.dataset.mediaRoot = ''
  fold.className = 'map-fold'
  fold.dataset.media = l.m.id
  fold.title = l.m.props.title || tr('common.map')
  fold.style.cssText = `--w:${w}px;--h:${h}px;--fw:${Math.round(w * FOLDED.w)}px;--fh:${Math.round(h * FOLDED.h)}px;--closer:${CLOSER}`
  fold.append(...paper(l))
  fold.addEventListener('click', (e) => {
    e.stopPropagation()
    onClick(fold)
  })
  el.append(fold)
  return el
}
/** The same, tiny: among others in a row. */
export function foldSnap(l: Laid, size: number) {
  const el = document.createElement('span'), { w, h } = openSize(l), k = size / Math.sqrt(w * h)
  el.className = 'map-fold is-tiny'
  el.dataset.media = l.m.id
  el.style.cssText = `--fw:${Math.round(w * k)}px;--fh:${Math.round(h * k)}px;--w:${Math.round(w * k)}px;--h:${Math.round(h * k)}px;--closer:1`
  el.append(...paper(l))
  return el
}
