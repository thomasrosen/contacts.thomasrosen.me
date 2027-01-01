import { tr } from '@/i18n'
import { Building, Images, Map as MapIcon, MapPin, Users } from '@/components/icons'
import { useApp } from '@/context'
import { liveThings } from '@/model/ops'
import { photos as allPhotos } from '@/model/documents'
import { usePhotoCount } from '@/model/mediaMany'
import { library, useMediaVersion } from '@/model/mediaStore'
import { livePlaces, orgCategories, orgsByCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { DEFAULT_MAP_SHOW, useUi } from '@/state/ui'
import { Segmented } from './calendar/segmented'
import { Mark } from './Mark'
import { OptionGroup, PickBadge, ViewOptions } from './ViewOptions'

/** What the big map shows: a badge for each kind and for each category of organisations, to switch it on or off. */
export function MapFilter() {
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
  const kinds = [
    { key: 'people', label: tr('common.persons'), icon: <Users />, n: liveThings(doc, KIND.person).length },
    { key: 'orgs', label: tr('common.orgs'), icon: <Building />, n: liveThings(doc, KIND.org).length },
    { key: 'places', label: tr('common.places'), icon: <MapPin />, n: livePlaces(doc).length },
    { key: 'photos', label: tr('common.photos'), icon: <Images />, n: onMap?.total ?? allPhotos().filter((m) => m.props.geo).length },
    ...(sheets ? [{ key: 'sheets' as const, label: tr('mapOptions.map-pictures'), icon: <MapIcon />, n: sheets }] : []),
  ] as const
  return (
    <ViewOptions
      show
      help="map"
      beside
      changed={[...kinds.map(({ key }) => !shown[key]), orgs && categories.length > 0]}
      onReset={() => set({ ...DEFAULT_MAP_SHOW, satellite: shown.satellite })}
    >
      <OptionGroup badges>
        {kinds.map(({ key, ...k }) => (
          <PickBadge key={key} {...k} on={shown[key]} onClick={() => set({ [key]: !shown[key], ...(key === 'orgs' && { categories: [] }) })} />
        ))}
      </OptionGroup>
      {orgs && used.length > 0 && (
        <OptionGroup title={tr('common.orgs')} badges>
          {used.map((c) => (
            <PickBadge key={c.id} icon={<Mark mark={c.mark} className="text-base leading-none text-foreground" />} label={c.label} n={by.get(c.id)!.length} on={isOn(c.id)} onClick={() => toggle(c.id)} />
          ))}
        </OptionGroup>
      )}
    </ViewOptions>
  )
}

/** How the big map shows it: on what ground. */
export function MapOptions() {
  const satellite = useUi((s) => s.mapShow.satellite)
  const set = (on: boolean) => useUi.getState().set({ mapShow: { ...useUi.getState().mapShow, satellite: on } })
  return (
    <ViewOptions help="map-move" beside changed={[satellite]} onReset={() => set(DEFAULT_MAP_SHOW.satellite)}>
      <OptionGroup title={tr('viewOptions.map-type')}>
        <Segmented label={tr('viewOptions.map-type')} value={satellite ? 'satellite' : 'map'} options={[{ value: 'map', label: tr('common.map') }, { value: 'satellite', label: tr('mapOptions.satellite') }]} onChange={(v) => set(v === 'satellite')} />
      </OptionGroup>
    </ViewOptions>
  )
}
