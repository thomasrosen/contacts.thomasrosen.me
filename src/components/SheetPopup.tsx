import { tr } from '@/i18n'
import type { Map as MLMap } from 'maplibre-gl'
import { ArrowDownToLine, ArrowUpToLine, FileText, Fold, Image } from '@/components/icons'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GlassPane, glassMenu } from '@/components/glass/Glass'
import { menuRow } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { LngLat } from '@/model/geoData'
import type { SheetLies } from '@/state/ui'
import { maplibregl } from './mapEngine'

type Actions = { /** it is a page of a PDF */ pdf: boolean; /** how it lies on the map now; null: folded */ lies: SheetLies | null; onPhoto: () => void; onLay: (lies: SheetLies | null) => void }

/** What can be done with a picture of a map on the big one: always three things. */
export function SheetActions({ pdf, lies, onPhoto, onLay, item }: Actions & { item: (icon: ReactNode, label: string, onClick: () => void) => ReactNode }) {
  return (
    <>
      {item(pdf ? <FileText /> : <Image />, pdf ? tr('sheetPopup.show-pdf') : tr('sheetPopup.show-photo'), onPhoto)}
      {lies !== 'over' && item(<ArrowUpToLine />, lies ? tr('sheetPopup.above-all') : tr('sheetPopup.unfold-above'), () => onLay('over'))}
      {lies !== 'under' && item(<ArrowDownToLine />, lies ? tr('sheetPopup.below-labels') : tr('sheetPopup.unfold-below'), () => onLay('under'))}
      {lies && item(<Fold />, tr('common.collapse'), () => onLay(null))}
    </>
  )
}

/** The same as buttons, above the icon or where a map that is unfolded was tapped. */
export function SheetPopup({ map, at, icon, title, onClose, ...actions }: Actions & { map: MLMap; at: LngLat; icon?: HTMLElement; title?: string; onClose: () => void }) {
  const [box] = useState(() => document.createElement('div'))
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    // above the icon as it is once it has opened a little; at the edges of the screen it moves aside, at the top it goes below
    const away = icon ? parseFloat(getComputedStyle(icon).getPropertyValue('--h')) / 2 + 8 : 10
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, className: 'sheet-popup', maxWidth: 'none', anchor: 'bottom', offset: [0, -away] }).setLngLat(at).setDOMContent(box).addTo(map)
    const { x, y } = map.project(at), half = box.offsetWidth / 2, wide = map.getContainer().clientWidth
    // the buttons of the map stand on the right
    const aside = Math.max(half + 8 - x, Math.min(0, wide - 68 - half - x))
    popup.setOffset([aside, y - away - box.offsetHeight < 72 ? away + box.offsetHeight : -away])
    icon?.classList.add('is-open')
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      icon?.classList.remove('is-open')
      popup.remove()
    }
  }, [map, at, icon, box])
  return createPortal(
    <div role="menu" aria-label={title || tr('common.map')} className={cn(glassMenu, 'glass-opens relative')}>
      <GlassPane className="min-w-60 p-1.5">
      <SheetActions
        {...actions}
        item={(icon, label, onClick) => (
          <button key={label} role="menuitem" className={cn(menuRow, 'whitespace-nowrap hover:bg-accent')} onClick={onClick}>
            {icon} {label}
          </button>
        )}
      />
      </GlassPane>
    </div>,
    box,
  )
}
