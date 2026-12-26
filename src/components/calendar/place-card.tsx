import { MapPin } from '@/components/icons'
import type { ReactNode } from 'react'
import { useI18n } from './lib/i18n'
import type { CalendarPlace } from './lib/types'

/** Where it takes place, like an address of a person: its name, the address in lines, a small map at the right. A tap opens the map. */
export function PlaceCard({ place, map }: { place: CalendarPlace; /** A small still map, 76 px wide. */ map?: ReactNode }) {
  const { t } = useI18n()
  const query = encodeURIComponent([place.name, place.address].filter(Boolean).join(', '))
  return (
    <a data-slot="place-card" href={`https://www.google.com/maps/search/?api=1&query=${query}`} target="_blank" rel="noreferrer" title={t.event.openMap} className="group/place flex items-start gap-3 px-3 py-2.5 text-sm transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted">
      <span className="min-w-0 flex-1 py-0.5 break-words">
        <span className="block font-medium">{place.name}</span>
        {place.address?.split(', ').map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </span>
      <span className="relative flex min-h-[76px] w-[76px] shrink-0 items-center justify-center self-stretch overflow-hidden rounded-xl bg-muted text-muted-foreground ring-1 ring-black/5 ring-inset dark:ring-white/10">{map ?? <MapPin className="size-5" />}</span>
    </a>
  )
}
