import { ChartGantt, MoveHorizontal } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { BIRTHS, lifelines } from '@/model/lifelines'
import { docStamp, getThing, VISIBLE_KEYS } from '@/model/ops'
import { throttledSave, useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { CalendarContext, type CalendarState } from './calendar/calendar-context'
import { I18nContext } from './calendar/lib/i18n'
import { DAY, nowMinutes, partialRange } from './calendar/lib/time'
import type { CalendarEvent } from './calendar/lib/types'
import { Timeline, type TimelineHandle } from './calendar/timeline'
import type { Face } from './calendar/timeline-names'
import { TimelineLegend } from './calendar/timeline-legend'
import { TimelineZoom } from './calendar/timeline-zoom'
import { GERMAN } from './calendarGerman'
import { Button } from './ui/button'
import { MainViewNav } from './MainViewSwitch'
import { ThingAvatar } from './ThingAvatar'

const NO_EVENTS = { days: () => [] }
const BIRTH_GROUP = { id: BIRTHS, name: 'Geburten', color: 'var(--foreground)' }
const KEYS = [...VISIBLE_KEYS, 'role']
const saveRange = throttledSave('timelineRange'), saveRow = throttledSave('timelineRow')

/** For a small screen: from when on most connections and half of the births are, until today. */
function recent(items: CalendarEvent[]): [number, number] | undefined {
  const begin = (moment: boolean, part: number) => {
    const all = items.filter((i) => !!i.moment === moment).map((i) => partialRange(i.start)[0]).sort((a, b) => a - b)
    return all[Math.floor(all.length * part)] ?? Infinity
  }
  const from = Math.min(begin(false, 0.15), begin(true, 0.5)), now = nowMinutes()
  return from < now - 365 * DAY ? [from, now + (now - from) * 0.1] : undefined
}

/**
 * Connections as bars as long as they lasted, and births as strokes, on one line of time. A tap opens
 * the connection or the person; what belongs to whoever is open stays, the rest steps back.
 */
export function LifeTimeline() {
  const { doc, selection, select, clickGround, picked, compact } = useApp()
  useDocVersion(doc, { throttleMs: 300 })
  const stamp = docStamp(doc, { keys: KEYS, links: true })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { items, groups, who } = useMemo(() => lifelines(doc, BIRTH_GROUP), [doc, stamp])
  // another picture is another function
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const face = useCallback<Face>((who, size) => <ThingAvatar thing={getThing(doc, who.id)} size={size} />, [doc, stamp])
  const [range] = useState(() => useUi.getState().timelineRange ?? (compact ? recent(items) : undefined))
  const off = useUi((u) => u.timelineHidden)
  const hidden = useMemo(() => new Set(off), [off])
  const chart = useRef<TimelineHandle>(null)
  const [now] = useState(nowMinutes)
  /** Which of several connections of the same two was tapped. */
  const [tapped, setTapped] = useState('')

  // what belongs to the open connection, or to the people that are open or chosen
  const people = selection.kind === 'things' ? selection.ids : picked
  const pair = selection.kind === 'pair' ? [selection.a, selection.b] : undefined
  const about = [...(pair ?? people)].sort().join('|')
  const lit = useMemo(() => {
    const ids = about.split('|')
    const keys = [...who].filter(([, w]) => (pair ? w.length === 2 && w.every((id) => ids.includes(id)) : w.some((id) => ids.includes(id)))).map(([key]) => key)
    return keys.length ? new Set(keys) : undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [about, !pair, who])
  const selected = pair ? (lit?.has(tapped) ? tapped : lit?.values().next().value) : people.length === 1 ? people[0] : undefined

  const state = useMemo((): CalendarState => ({
    index: NO_EVENTS,
    sources: [],
    now,
    selected,
    open: ({ key }) => {
      const [a, b] = who.get(key) ?? []
      setTapped(key)
      if (b) select({ kind: 'pair', a, b })
      else if (a) select({ kind: 'things', ids: [a] })
    },
  }), [now, selected, who, select])
  const toggle = (id: string) => useUi.getState().set({ timelineHidden: off.includes(id) ? off.filter((x) => x !== id) : [...off, id] })

  return (
    <I18nContext value={GERMAN}>
      <CalendarContext value={state}>
        <div className="absolute inset-0 flex flex-col bg-background pt-(--toolbar-top) pr-(--pane-r) pl-(--pane-l)" onClick={(e) => !(e.target as Element).closest('button') && clickGround()}>
          <h1 className="sr-only">Zeitleiste</h1>
          <div className={cn('flex shrink-0 items-center gap-2 pr-(--edge-r) pl-(--edge-l)', !compact && 'min-h-12 pb-3')}>
            <MainViewNav />
            {!compact && <span className="flex-1" />}
            {!compact && items.length > 0 && <TimelineZoom onZoom={(f) => chart.current?.zoom(f)} onAll={() => chart.current?.showAll()} />}
          </div>
          {items.length ? (
            <>
              <div className="flex shrink-0 items-center">
                <TimelineLegend groups={groups} hidden={hidden} onToggle={toggle} className="min-w-0 flex-1 px-2 pb-1" />
                {compact && (
                  <Button variant="ghost" size="icon" className="mr-(--edge-r) shrink-0 rounded-full" title={GERMAN.t.timeline.all} aria-label={GERMAN.t.timeline.all} onClick={() => chart.current?.showAll()}>
                    <MoveHorizontal />
                  </Button>
                )}
              </div>
              <Timeline ref={chart} items={items} groups={groups} hidden={hidden} range={range} onRange={saveRange} row={useUi.getState().timelineRow} onRow={saveRow} face={face} lit={lit} attributes={(key) => (who.get(key)?.length === 1 ? { 'data-person-menu': key } : undefined)} bottom={compact && selection.kind !== 'none' ? innerHeight / 2 : 80} className="min-h-0 flex-1" />
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <ChartGantt className="size-10 text-muted-foreground" />
              <p className="font-medium">Noch keine Daten</p>
              <p className="max-w-96 text-sm text-muted-foreground">Hier stehen Verbindungen mit Beginn oder Ende und Geburtstage mit Jahr.</p>
            </div>
          )}
        </div>
      </CalendarContext>
    </I18nContext>
  )
}
