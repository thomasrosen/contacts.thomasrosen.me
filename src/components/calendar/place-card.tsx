import { MapPin, Navigation } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from './lib/i18n'
import type { CalendarPlace } from './lib/types'

/** Where it takes place; the arrow opens it in the device's map. `map`: a small map to show above. */
export function PlaceCard({ place, map }: { place: CalendarPlace; map?: ReactNode }) {
  const { t } = useI18n()
  const query = encodeURIComponent(place.address ?? place.name)
  return (
    <div data-slot="place-card">
      {map}
      <div className="flex items-center gap-3 px-3 py-2.5">
        <MapPin className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium break-words">{place.name}</p>
          {place.address && <p className="break-words text-muted-foreground">{place.address}</p>}
        </div>
        {place.address && (
          <a href={`https://maps.apple.com/?q=${query}`} target="_blank" rel="noreferrer" title={t.event.openMap} aria-label={t.event.openMap} className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted transition-colors hover:bg-foreground hover:text-background">
            <Navigation className="size-4" />
          </a>
        )}
      </div>
    </div>
  )
}
