import { Check, ChevronDown, Map as MapIcon, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { collator, displayName, getThing, kindOf, val } from '@/model/ops'
import { entryPeriod, placeAddress, placesByCategory, placeVisitors, type PlaceInfo } from '@/model/places'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { Button } from './ui/button'
import { Group } from './Grouped'
import { EmojiTile, PlaceRow } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'

/** Every place of one category, or only those somebody has among their addresses. */
export function PlaceCategoryPage({ id }: { id: string }) {
  const { doc, openPlaceCategories, setMainView, setListOpen, setSheetSnap, compact } = useApp()
  const [who, setWho] = useState('')
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">Nicht gefunden.</p>
  const visitors = placeVisitors(doc)
  const all = placesByCategory(doc).get(id) ?? []
  const people = [...new Set(all.flatMap((p) => (visitors.get(p.id) ?? []).filter((v) => kindOf(v.t) === KIND.person).map((v) => v.id)))].sort((a, b) => collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b))))
  const shown = who ? all.filter((p) => visitors.get(p.id)?.some((v) => v.id === who)) : all
  const entries = (p: PlaceInfo) => p.categories.filter((c) => c.id === id)
  const now = shown.filter((p) => entries(p).some((c) => !c.past)), before = shown.filter((p) => !now.includes(p))
  const rows = (list: PlaceInfo[]) =>
    list.map((p) => (
      <PlaceRow key={p.id} badges={false} place={p} line={[placeAddress(p), entries(p).map((c) => entryPeriod(c).split(' · ')[0]).filter(Boolean).join(', ')].filter(Boolean).join(' · ')} />
    ))
  const showOnMap = () => {
    useUi.getState().set({ mapPlaces: { show: true, categories: [id] } })
    setMainView('map')
    if (!compact) return
    setListOpen(false)
    setSheetSnap('peek')
  }
  const name = who && displayName(getThing(doc, who))
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <EmojiTile emoji={val(t, 'emoji')} size={80} className="bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10" />
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{displayName(t)}</h2>
        <p className="text-sm text-muted-foreground">{all.length === 1 ? '1 Ort' : `${all.length} Orte`}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={showOnMap}>
            <MapIcon /> Auf der Karte
          </Button>
          <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={() => openPlaceCategories()}>
            <Settings2 /> Bearbeiten
          </Button>
        </div>
      </div>
      {people.length > 0 && (
        <div className="mx-3 mb-2 flex justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-1.5 rounded-full px-3 py-1 text-sm text-primary hover:bg-black/5 dark:hover:bg-white/10">
              {name ? `Orte von ${name}` : 'Alle Personen'}
              <ChevronDown className="size-4 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onClick={() => setWho('')}>
                <span className="flex-1">Alle Personen</span>
                {!who && <Check />}
              </DropdownMenuItem>
              {people.map((p) => (
                <DropdownMenuItem key={p} onClick={() => setWho(p)}>
                  <ThingAvatar thing={getThing(doc, p)} size={24} />
                  <span className="min-w-0 flex-1 truncate">{displayName(getThing(doc, p))}</span>
                  {who === p && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {(now.length > 0 || !before.length) && (
        <Group>
          {rows(now)}
          {!now.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Noch keine Orte.</p>}
        </Group>
      )}
      {before.length > 0 && (
        <div className="[&_section>div]:opacity-75">
          <Group title="Früher">{rows(before)}</Group>
        </div>
      )}
    </div>
  )
}
