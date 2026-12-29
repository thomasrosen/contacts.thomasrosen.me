import { locale, tr } from '@/i18n'
import { useApp } from '@/context'
import { liveThings } from '@/model/ops'
import { photos as allPhotos } from '@/model/documents'
import { usePhotoCount } from '@/model/mediaMany'
import { library, useMediaVersion } from '@/model/mediaStore'
import { livePlaces, orgCategories, orgsByCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { FilterGroup, FilterOptions } from './Search'
import { Mark } from './Mark'
import { SwitchRow } from './calendar/setting-row'

/** What the big map shows, on top of its filter menu. */
export function MapOptions() {
  const { doc } = useApp()
  useMediaVersion()
  const shown = useUi((s) => s.mapShow)
  const { orgs, categories } = shown
  const set = (p: Partial<typeof shown>) => useUi.getState().set({ mapShow: { ...shown, ...p } })
  const by = orgsByCategory(doc)
  const used = orgCategories(doc).filter((c) => by.has(c.id))
  // none chosen means all of them
  const isOn = (id: string) => !categories.length || categories.includes(id)
  const toggle = (id: string) => {
    const next = categories.length ? (categories.includes(id) ? categories.filter((c) => c !== id) : [...categories, id]) : used.map((c) => c.id).filter((c) => c !== id)
    set(next.length ? { categories: next.length === used.length ? [] : next } : { orgs: false, categories: [] })
  }
  const onMap = usePhotoCount({ box: [-180, -90, 180, 90] })
  const sheets = library().live.filter((m) => m.props.sheet).length
  const count = (n: number) => <span className="text-xs text-muted-foreground tabular-nums">{n.toLocaleString(locale)}</span>
  return (
    <FilterOptions title={tr('mapOptions.on-map')}>
      <FilterGroup>
        <SwitchRow label={tr('common.persons')} extra={count(liveThings(doc, KIND.person).length)} checked={shown.people} onChange={(people) => set({ people })} />
        <SwitchRow label={tr('common.orgs')} extra={count(liveThings(doc, KIND.org).length)} checked={orgs} onChange={(on) => set({ orgs: on, categories: [] })} />
        {orgs &&
          used.map((c) => (
            <SwitchRow key={c.id} indent icon={<Mark mark={c.mark} className="flex w-5 justify-center text-base leading-none" />} label={c.label} extra={count(by.get(c.id)!.length)} checked={isOn(c.id)} onChange={() => toggle(c.id)} />
          ))}
        <SwitchRow label={tr('common.places')} extra={count(livePlaces(doc).length)} checked={shown.places} onChange={(places) => set({ places })} />
        <SwitchRow label={tr('common.photos')} extra={count(onMap?.total ?? allPhotos().filter((m) => m.props.geo).length)} checked={shown.photos} onChange={(photos) => set({ photos })} />
        {sheets > 0 && <SwitchRow label={tr('mapOptions.map-pictures')} extra={count(sheets)} checked={shown.sheets} onChange={(sheets) => set({ sheets })} />}
      </FilterGroup>
      <FilterGroup>
        <SwitchRow label={tr('mapOptions.satellite')} checked={shown.satellite} onChange={(satellite) => set({ satellite })} />
      </FilterGroup>
    </FilterOptions>
  )
}
