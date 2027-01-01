import { ThingAreas } from '@/components/AreaPicker'
import { tr } from '@/i18n'
import { PageTop } from '@/components/PageTop'
import { ListRow, RowText } from '@/components/ListRow'
import { Check, ChevronDown, Images, Map as MapIcon, Settings2 } from '@/components/icons'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { categoryMark } from '@/model/mark'
import { collator, displayName, getThing, kindOf } from '@/model/ops'
import { useLabelCounts } from '@/model/mediaMany'
import { library } from '@/model/mediaStore'
import { addToken } from '@/model/filter'
import { addressesByOrg, entryPeriod, orgAddress, orgsByCategory, peopleByCategory, partsText, placeInfo, placesByCategory, tasksByCategory, whereIs, type OrgInCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { byDue, taskOf } from '@/model/tasks'
import { useUi } from '@/state/ui'
import { Button } from './ui/button'
import { Group } from './Grouped'
import { MarkTile, PlaceRow } from './PlaceParts'
import { FactsSection } from './facts/FactsGroup'
import { TaskRow } from './tasks/parts'
import { ThingAvatar } from './ThingAvatar'
import { UsageFooter } from './Usage'

const everyFile = () => library().live
/** Everything with one label: people, organisations (or only those somebody has among their addresses), places, photos and files. */
export function OrgCategoryPage({ id }: { id: string }) {
  const { doc, filter, clickThing, openCategories, setMainView } = useApp()
  const labels = useLabelCounts(doc, everyFile)
  const [who, setWho] = useState('')
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const visitors = addressesByOrg(doc)
  const all = orgsByCategory(doc).get(id) ?? []
  const people = [...new Set(all.flatMap((o) => (visitors.get(o.id) ?? []).filter((v) => kindOf(v.t) === KIND.person).map((v) => v.id)))].sort((a, b) => collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b))))
  const labelled = peopleByCategory(doc).get(id) ?? [], places = placesByCategory(doc).get(id) ?? [], tasks = (tasksByCategory(doc).get(id) ?? []).map((x) => taskOf(x.id, x.t)).sort(byDue), media = labels.get(id) ?? 0
  const shown = who ? all.filter((o) => visitors.get(o.id)?.some((v) => v.id === who)) : all
  const now = shown.filter((o) => o.categories.some((c) => !c.past)), before = shown.filter((o) => !now.includes(o))
  const rows = (list: OrgInCategory[]) =>
    list.map((o) => {
      const adr = orgAddress(o.t)
      const line = [adr && partsText(whereIs(doc, adr).parts), o.categories.map((c) => entryPeriod(c).split(' · ')[0]).filter(Boolean).join(', ')].filter(Boolean).join(' · ')
      return (
        <ListRow key={o.id} onClick={() => clickThing(o.id, false)}>
          <ThingAvatar thing={o.t} size={36} />
          <RowText title={displayName(o.t)} sub={line} />
        </ListRow>
      )
    })
  const showOnMap = () => {
    const { mapShow, set } = useUi.getState()
    set({ mapShow: { ...mapShow, orgs: true, places: true, categories: [id] } })
    setMainView('map')
  }
  const name = who && displayName(getThing(doc, who))
  return (
    <div className="pb-8">
      <PageTop picture={<MarkTile mark={categoryMark(id, t)} size={80} className="bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10" />} title={<>{displayName(t)}<ThingAreas thing={t} className="ml-2" /></>}>
        <p className="text-sm text-muted-foreground">{tr('placeCategories.n-uses', { n: all.length + labelled.length + places.length + tasks.length + media })}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {all.length + places.length > 0 && (
            <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={showOnMap}>
              <MapIcon /> {tr('common.show-on-map')}
            </Button>
          )}
          {media > 0 && (
            <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={() => useUi.getState().go({ view: 'documents', filter: addToken(filter, { k: 'orgCategory', id }) })}>
              <Images /> {tr('orgCategoryPage.media', { n: media })}
            </Button>
          )}
          <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={() => openCategories(undefined, id)}>
            <Settings2 /> {tr('common.edit')}
          </Button>
        </div>
      </PageTop>
      {people.length > 0 && (
        <div className="mx-3 mb-2 flex justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-1.5 rounded-full px-3 py-1 text-sm text-primary hover:bg-black/5 dark:hover:bg-white/10">
              {name || tr('orgCategoryPage.all-persons')}
              <ChevronDown className="size-4 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <MenuItem onClick={() => setWho('')}>
                <span className="flex-1">{tr('orgCategoryPage.all-persons')}</span>
                {!who && <Check />}
              </MenuItem>
              {people.map((p) => (
                <MenuItem key={p} onClick={() => setWho(p)}>
                  <ThingAvatar thing={getThing(doc, p)} size={24} />
                  <span className="min-w-0 flex-1 truncate">{displayName(getThing(doc, p))}</span>
                  {who === p && <Check />}
                </MenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {labelled.length > 0 && <Group title={tr('common.persons')}>{rows(labelled)}</Group>}
      {places.length > 0 && (
        <Group title={tr('common.places')}>
          {places.map((p) => (
            <PlaceRow key={p.id} place={placeInfo(doc, p.id, p.t)} />
          ))}
        </Group>
      )}
      {tasks.length > 0 && (
        <Group title={tr('common.tasks')}>
          {tasks.map((x) => (
            <TaskRow key={x.id} task={x} labels={false} main />
          ))}
        </Group>
      )}
      {(now.length > 0 || (!before.length && !labelled.length && !places.length && !tasks.length && !media)) && (
        <Group>
          {rows(now)}
          {!now.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('orgCategoryPage.empty')}</p>}
        </Group>
      )}
      {before.length > 0 && (
        <div className="[&_section>div]:opacity-75">
          <Group title={tr('orgCategoryPage.former')}>{rows(before)}</Group>
        </div>
      )}
      <FactsSection on={[id]} />
      <UsageFooter id={id} stamps={t} />
    </div>
  )
}
