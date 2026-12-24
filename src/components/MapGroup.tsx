import { MapPin } from 'lucide-react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { displayName, getThing } from '@/model/ops'
import type { MapItem } from './mapThings'
import { MediaCrop } from './photo/MediaView'
import { showPhoto } from './photo/open'
import { ThingAvatar } from './ThingAvatar'

/** A group on the map that zooming in can't part. */
export type OpenGroup = { el: HTMLElement; items: MapItem[] }

const row = 'flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm font-medium hover:bg-foreground/5'

/** Everything at one spot of the map: the place, who is there, the photos. */
export function MapGroup({ group, onClose, onOpen }: { group: OpenGroup | null; onClose: () => void; onOpen: (item: Exclude<MapItem, { k: 'photo' }>) => void }) {
  const { doc, select } = useApp()
  const items = group?.items ?? []
  const people = [...new Set(items.flatMap((x) => (x.k === 'people' ? x.p.ids : x.k === 'spot' ? x.s.ids : [])))]
  const photos = items.flatMap((x) => (x.k === 'photo' ? [x.m] : []))
  const go = (f: () => void) => {
    onClose()
    f()
  }
  return (
    <Popover open={!!group} onOpenChange={(open) => !open && onClose()}>
      <PopoverContent anchor={group?.el} side="top" sideOffset={10} className="max-h-[min(24rem,60dvh)] w-72 gap-0 overflow-y-auto rounded-2xl p-1.5">
        {items.map((x) =>
          x.k === 'photo' || (x.k === 'spot' && !x.s.place) ? null : (
            <button key={x.k === 'people' ? x.p.key : x.s.key} className={row} onClick={() => go(() => onOpen(x))}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground/[0.07]">
                <MapPin className="size-4.5" />
              </span>
              <span className="min-w-0 truncate">{x.k === 'people' ? x.p.name : x.s.name}</span>
            </button>
          ),
        )}
        {people.map((id) => (
          <button key={id} className={row} data-person-menu={id} onClick={() => go(() => select({ kind: 'things', ids: [id] }))}>
            <ThingAvatar thing={getThing(doc, id)} size={36} />
            <span className="min-w-0 truncate">{displayName(getThing(doc, id))}</span>
          </button>
        ))}
        {photos.length > 0 && (
          <div className="grid grid-cols-4 gap-1.5 p-1.5">
            {photos.map((m) => (
              <button key={m.id} className="transition hover:brightness-95" title={m.props.title || 'Foto öffnen'} onClick={(e) => {
                  showPhoto(m.id, { from: e.currentTarget, list: photos.map((x) => x.id) })
                  onClose()
                }}>
                <MediaCrop m={m} size={60} className="aspect-square w-full rounded-lg" />
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
