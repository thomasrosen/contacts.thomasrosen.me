import { Copy, ExternalLink } from 'lucide-react'
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { MAP_SERVICES, type MapQuery } from '@/model/mapLinks'
import { holdMenu } from './PersonActions'

/** Right click or long press: the place in Google Maps, Apple Karten or OpenStreetMap. `render`: the element it is about. */
export function MapMenu({ query, render, children }: { query: MapQuery | null; render: ReactElement; children?: ReactNode }) {
  const release = useRef<(() => void) | null>(null)
  const close = () => {
    release.current?.()
    release.current = null
  }
  useEffect(() => close, [])
  if (!query) return <ContextMenu disabled><ContextMenuTrigger render={render}>{children}</ContextMenuTrigger></ContextMenu>
  return (
    <ContextMenu onOpenChange={(open) => (open ? (release.current ??= holdMenu()) : close())}>
      <ContextMenuTrigger render={render}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52 pointer-coarse:w-64">
        <ContextMenuGroup>
          <ContextMenuLabel>Öffnen in</ContextMenuLabel>
          {MAP_SERVICES.map((s) => (
            <ContextMenuItem key={s.name} render={<a href={s.href(query)} target="_blank" rel="noreferrer" />}>
              <ExternalLink /> {s.name}
            </ContextMenuItem>
          ))}
        </ContextMenuGroup>
        <ContextMenuSeparator />
        {/* this menu takes the place of the browser's own */}
        <ContextMenuItem onClick={() => void navigator.clipboard?.writeText(query.text)}>
          <Copy /> Kopieren
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** A link to the place in the first map service; right click or long press offers all of them. */
export function MapLink({ query, className, children }: { query: MapQuery; className?: string; children: ReactNode }) {
  const [first] = MAP_SERVICES
  return (
    <MapMenu query={query} render={<a href={first.href(query)} target="_blank" rel="noreferrer" className={className} title={`In ${first.name} öffnen (Rechtsklick: andere Karten)`} />}>
      {children}
    </MapMenu>
  )
}
