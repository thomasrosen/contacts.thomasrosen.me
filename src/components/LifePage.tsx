import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import type * as Y from 'yjs'
import { ChevronRight, History, MapPinned } from '@/components/icons'
import { ListRow, RowLine, RowText } from '@/components/ListRow'
import { useState } from 'react'
import { useApp } from '@/context'
import { inArea, parseArea } from '@/model/area'
import { PERSON_FIELDS } from '@/model/fields'
import { useGeoVersion } from '@/model/geoCache'
import { CV, entriesOfLife, lifeEmoji, lifeOf, lifeText, type LifeEntry } from '@/model/life'
import { aboutThing } from '@/model/listFind'
import { lifeSpot } from '@/model/onMap'
import { getThing, propValue, val } from '@/model/ops'
import { personLabels } from '@/model/places'
import type { YThing } from '@/model/schema'
import { useUi } from '@/state/ui'
import { AddressRow } from './AddressRow'
import { FieldNotes } from './comments/Comments'
import { Group } from './Grouped'
import { FindGroup } from './ListFind'
import { lifeTarget } from './lifeTarget'
import { requestMapCamera, requestMapFit } from './mapCamera'
import { Markdown } from './Markdown'
import { EmojiTile } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'

/** So many at once. */
const PAGE = 100

/** What a list is called: the CV, or the label of the addresses in it. */
export const lifeTitle = (doc: Y.Doc, of: string) => (of === CV ? tr('common.life-story') : wordText(doc, personLabels(doc).find((l) => l.key === of)?.label ?? of))

const showLife = (id: string, of: string) => useUi.getState().showLife(id, of)

/** One station of somebody's life, or a place they were at or would like to go to. */
function LifeRow({ e, person, plain, onOpen }: { e: LifeEntry; person: string; /** in a list of only such: what it is to them stands above it */ plain?: boolean; onOpen: (e: LifeEntry) => void }) {
  const { doc } = useApp()
  const t = getThing(doc, person), { title, what, where } = lifeText(doc, e)
  const fixed = e.kind === 'born' ? tr('common.born') : e.kind === 'died' ? tr('common.died') : ''
  const sub = [fixed ? title : plain ? '' : what, where].filter(Boolean).join(' · ')
  const comment = e.link ? val(e.link.t, 'note').trim() : String((e.adr ?? e.date)?.get('comment') ?? '').trim()
  return (
    <div>
      <ListRow top onClick={() => onOpen(e)}>
        {e.org ? <ThingAvatar thing={getThing(doc, e.org)} size={36} /> : <EmojiTile emoji={lifeEmoji(doc, e)} />}
        <RowText title={fixed || title} sub={sub}>
          {e.period && <RowLine wrap>{[e.period, e.note].filter(Boolean).join(' · ')}</RowLine>}
          {comment && <span className="mt-0.5 line-clamp-4 block text-xs text-muted-foreground italic"><Markdown text={comment} /></span>}
        </RowText>
      </ListRow>
      {t && !e.link && <div className="pr-3 pb-2 pl-15 text-sm empty:hidden"><FieldNotes thing={t} propId={e.id} /></div>}
    </div>
  )
}

/** Turns the map to all of them; the sheet of a phone goes down for that. */
function MapButton({ id, of }: { id: string; of: string }) {
  const { mainView, setSheetSnap } = useApp()
  return (
    <button
      type="button"
      className="-my-2 flex items-center gap-1 rounded-md py-2 text-xs font-medium text-primary"
      title={tr('common.show-on-map')}
      onClick={() => {
        if (mainView !== 'map') return showLife(id, of)
        setSheetSnap('peek')
        requestMapFit()
      }}
    >
      <MapPinned className="size-3.5" bold /> {tr('common.map')}
    </button>
  )
}

/**
 * A person's life story, or one list of their places (`of`, see model/life.ts), next to the map that shows only
 * these (WorldMap). `area`: only what is in that circle, for signs that lie on each other.
 */
export function LifePage({ id, of, area }: { id: string; of: string; area?: string }) {
  const { doc, select, mainView } = useApp()
  useGeoVersion()
  const [shown, setShown] = useState(PAGE)
  const at = (e: LifeEntry) => {
    const spot = lifeSpot(doc, e)
    return spot === 'unknown' ? null : spot
  }
  const circle = area ? parseArea(area) : null
  const all = entriesOfLife(lifeOf(doc, id), of).filter((e) => {
    const spot = circle && at(e)
    return !circle || (!!spot && inArea(circle, spot.at))
  })
  const open = (e: LifeEntry) => {
    const spot = at(e), to = lifeTarget(doc, e, id)
    if (to) select(to)
    if (!spot || mainView !== 'map') return
    // phone: half of it is the map
    useUi.getState().set({ sheetSnap: 'half' })
    requestMapCamera({ center: spot.at, zoom: spot.zoom })
  }
  const about = (e: LifeEntry) => {
    const { title, what, where } = lifeText(doc, e), it = e.org ? aboutThing(doc, e.org) : { text: '', facets: [] }, town = where || (e.org ? '' : title)
    return { text: [title, what, where, e.period, e.adr && propValue(e.adr), it.text].filter(Boolean).join('\n'), facets: [...(town ? [{ of: 'towns', key: town.toLowerCase(), label: town }] : []), ...it.facets] }
  }
  if (!all.length) return <p className="p-4 text-center text-sm text-muted-foreground">{tr('life.nothing')}</p>
  return (
    <div className="pt-2 pb-8">
      <FindGroup
        title={of === CV ? tr('life.stations', { n: all.length }) : tr('common.n-places', { n: all.length })}
        sort={<MapButton id={id} of={of} />}
        least={6}
        items={all}
        about={about}
        rows={(found) => (
          <>
            {found.slice(0, shown).map((e) => (
              <LifeRow key={e.id} e={e} person={id} plain={of !== CV} onOpen={open} />
            ))}
            {found.length > shown && (
              <button className="w-full px-3 py-2.5 text-center text-sm text-primary hover:bg-muted/50" onClick={() => setShown(shown + PAGE)}>
                {tr('common.show-more')}
              </button>
            )}
          </>
        )}
      />
    </div>
  )
}

/**
 * On a person's page: where they live and work now, where they were born, when they died. All the rest is one tap
 * away, next to the map: the whole life story, and what they visited, would like to see or rated, with its towns.
 */
export function LifeGroup({ id, thing }: { id: string; thing: YThing }) {
  const { doc, select } = useApp()
  const { home, work, born, died, cv, groups } = lifeOf(doc, id)
  // the birthday alone stands among the dates
  const shown = [home, ...work, born?.adr && born, died].filter((e): e is LifeEntry => !!e), rest = cv.filter((e) => !shown.includes(e) && e !== born)
  const open = (e: LifeEntry) => {
    const to = lifeTarget(doc, e, id)
    if (to) select(to)
  }
  const more = [...new Set(rest.map((e) => (e.org ? lifeText(doc, { ...e, link: undefined }).title : lifeText(doc, e).where || lifeText(doc, e).title)))]
  return (
    <>
      {(shown.length > 0 || rest.length > 0) && (
        <Group title={tr('common.life-story')}>
          {shown.map((e) =>
            e.kind === 'address' && e.adr ? <AddressRow key={e.id} thingId={id} thing={thing} def={PERSON_FIELDS.adr} propId={e.id} prop={e.adr} removable /> : <LifeRow key={e.id} e={e} person={id} onOpen={open} />,
          )}
          {(rest.length > 0 || shown.length > 1) && (
            <ListRow onClick={() => showLife(id, CV)}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><History className="size-4.5" /></span>
              <RowText title={tr('life.all')} sub={more.join(', ')} />
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </ListRow>
          )}
        </Group>
      )}
      {groups.length > 0 && (
        <Group title={tr('common.places')}>
          {groups.map((g) => (
            <ListRow key={g.key} onClick={() => showLife(id, g.key)}>
              <EmojiTile emoji={g.emoji} />
              <RowText title={lifeTitle(doc, g.key)} sub={g.towns.join(', ')} />
              <span className="text-xs text-muted-foreground tabular-nums">{g.entries.length}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </ListRow>
          ))}
        </Group>
      )}
    </>
  )
}
