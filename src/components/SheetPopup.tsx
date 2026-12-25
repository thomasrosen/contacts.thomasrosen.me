import type { Map as MLMap } from 'maplibre-gl'
import { ArrowDownToLine, ArrowUpToLine, FileText, FoldVertical, Image } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import type { LngLat } from '@/model/geoData'
import type { SheetLies } from '@/state/ui'
import { floatSurface } from './MainViewSwitch'
import { maplibregl } from './mapEngine'

type Actions = { /** it is a page of a PDF */ pdf: boolean; /** how it lies on the map now; null: folded */ lies: SheetLies | null; onPhoto: () => void; onLay: (lies: SheetLies | null) => void }

/** What can be done with a picture of a map on the big one: always three things. */
export function SheetActions({ pdf, lies, onPhoto, onLay, item }: Actions & { item: (icon: ReactNode, label: string, onClick: () => void) => ReactNode }) {
  return (
    <>
      {item(pdf ? <FileText /> : <Image />, pdf ? 'PDF anzeigen' : 'Foto anzeigen', onPhoto)}
      {lies !== 'over' && item(<ArrowUpToLine />, lies ? 'Über alles legen' : 'Über allem ausklappen', () => onLay('over'))}
      {lies !== 'under' && item(<ArrowDownToLine />, lies ? 'Unter Beschriftungen legen' : 'Unter Beschriftungen ausklappen', () => onLay('under'))}
      {lies && item(<FoldVertical />, 'Einklappen', () => onLay(null))}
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
    <div role="menu" aria-label={title || 'Karte'} className={cn('min-w-60 animate-in rounded-2xl p-1.5 text-sm duration-150 fade-in-0 zoom-in-95', floatSurface)}>
      <SheetActions
        {...actions}
        item={(icon, label, onClick) => (
          <button key={label} role="menuitem" className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left font-medium whitespace-nowrap transition-colors hover:bg-sidebar-accent [&_svg]:size-4.5" onClick={onClick}>
            {icon} {label}
          </button>
        )}
      />
    </div>,
    box,
  )
}
