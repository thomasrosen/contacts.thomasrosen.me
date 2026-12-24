import { Check, ChevronDown, Map as MapIcon, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { collator, displayName, getThing, kindOf, val } from '@/model/ops'
import { addressesByOrg, entryPeriod, orgAddress, orgsByCategory, partsText, whereIs, type OrgInCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { Button } from './ui/button'
import { Group } from './Grouped'
import { EmojiTile } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'
import { UsageFooter } from './Usage'

const orgsText = (n: number) => (n === 1 ? '1 Organisation' : `${n} Organisationen`)

/** Every organisation of one category, or only those somebody has among their addresses. */
export function OrgCategoryPage({ id }: { id: string }) {
  const { doc, clickThing, openPlaceCategories, setMainView, setListOpen, setSheetSnap, compact } = useApp()
  const [who, setWho] = useState('')
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">Nicht gefunden.</p>
  const visitors = addressesByOrg(doc)
  const all = orgsByCategory(doc).get(id) ?? []
  const people = [...new Set(all.flatMap((o) => (visitors.get(o.id) ?? []).filter((v) => kindOf(v.t) === KIND.person).map((v) => v.id)))].sort((a, b) => collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b))))
  const shown = who ? all.filter((o) => visitors.get(o.id)?.some((v) => v.id === who)) : all
  const now = shown.filter((o) => o.categories.some((c) => !c.past)), before = shown.filter((o) => !now.includes(o))
  const rows = (list: OrgInCategory[]) =>
    list.map((o) => {
      const adr = orgAddress(o.t)
      const line = [adr && partsText(whereIs(doc, adr).parts), o.categories.map((c) => entryPeriod(c).split(' · ')[0]).filter(Boolean).join(', ')].filter(Boolean).join(' · ')
      return (
        <button key={o.id} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => clickThing(o.id, false)}>
          <ThingAvatar thing={o.t} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{displayName(o.t)}</span>
            {line && <span className="block truncate text-xs text-muted-foreground">{line}</span>}
          </span>
        </button>
      )
    })
  const showOnMap = () => {
    const { mapShow, set } = useUi.getState()
    set({ mapShow: { ...mapShow, orgs: true, categories: [id] } })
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
        <p className="text-sm text-muted-foreground">{orgsText(all.length)}</p>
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
              {name || 'Alle Personen'}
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
          {!now.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Noch keine Organisationen.</p>}
        </Group>
      )}
      {before.length > 0 && (
        <div className="[&_section>div]:opacity-75">
          <Group title="Früher">{rows(before)}</Group>
        </div>
      )}
      <UsageFooter id={id} stamps={t} />
    </div>
  )
}
