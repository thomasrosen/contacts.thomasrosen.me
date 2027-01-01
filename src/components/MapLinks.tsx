import { tr } from '@/i18n'
import { Copy, ExternalLink } from '@/components/icons'
import { cloneElement, useEffect, useRef, type ReactElement, type ReactNode } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { MAP_SERVICES, type MapQuery } from '@/model/mapLinks'
import { holdMenu } from './PersonActions'

/** In a menu: the place in Google Maps, Apple Karten or OpenStreetMap, and its address to copy. */
export function MapItems({ query }: { query: MapQuery }) {
  return (
    <>
      <MenuGroup>
        <MenuLabel>{tr('mapLinks.open-in')}</MenuLabel>
        {MAP_SERVICES.map((s) => (
          <MenuItem key={s.name} render={<a href={s.href(query)} target="_blank" rel="noreferrer" />}>
            <ExternalLink /> {s.name}
          </MenuItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem onClick={() => void navigator.clipboard?.writeText(query.text)}>
        <Copy /> {tr('common.copy')}
      </MenuItem>
    </>
  )
}

/** Right click or long press on an address that is nothing one can choose (that has these in its own menu, PersonActions.tsx). `render`: the element it is about; without a `query` only that. */
export function MapMenu({ query, render, children }: { query: MapQuery | null; render: ReactElement; children?: ReactNode }) {
  const release = useRef<(() => void) | null>(null)
  const close = () => {
    release.current?.()
    release.current = null
  }
  useEffect(() => close, [])
  if (!query) return cloneElement(render, undefined, children)
  return (
    <ContextMenu onOpenChange={(open) => (open ? (release.current ??= holdMenu()) : close())}>
      <ContextMenuTrigger render={render}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52 pointer-coarse:w-64">
        <MapItems query={query} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** A link to the place in the first map service; right click or long press offers all of them. */
export function MapLink({ query, className, children }: { query: MapQuery; className?: string; children: ReactNode }) {
  const [first] = MAP_SERVICES
  return (
    <MapMenu query={query} render={<a href={first.href(query)} target="_blank" rel="noreferrer" className={className} title={tr('mapLinks.open-in-named', { name: first.name })} />}>
      {children}
    </MapMenu>
  )
}
