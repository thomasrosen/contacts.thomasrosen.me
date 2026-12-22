import { useVirtualizer } from '@tanstack/react-virtual'
import { CalendarX2 } from 'lucide-react'
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { AgendaRow } from './agenda-row'
import { useCalendar } from './calendar-context'
import { DayTile } from './day-tile'
import { useI18n } from './lib/i18n'
import { lastDayOf } from './lib/layout'
import { dayOf, isoDay, monthStart } from './lib/time'
import { useGlideTo } from './lib/use-glide-to'
import { useInSight } from './lib/use-in-sight'
import type { Occurrence } from './lib/types'
import { PhaseList } from './phase-list'

export type AgendaViewHandle = { goTo: (day: number, smooth?: boolean) => void }
export type AgendaViewProps = { day: number; onDay?: (day: number) => void; query?: string; top?: number; bottom?: number; ref?: Ref<AgendaViewHandle> }

/** Days that are listed to both sides. */
const REACH = 500
/** What of the later days stays in sight above the one that was gone to. */
const PEEK = 72

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const matches = (o: Occurrence, words: string[]) => {
  const { title, place, people, note } = o.event
  const text = fold([title, place?.name, place?.address, note, ...(people ?? []).map((p) => p.name)].filter(Boolean).join(' '))
  return words.every((w) => text.includes(w))
}

type Day = { day: number; list: Occurrence[]; /** The month begins here (from above), and its card begins or ends. */ month?: boolean; opens?: boolean; closes?: boolean; mark?: boolean }

/** All events one below the other, the latest on top, day by day in cards for each month. `query` leaves only those that match. */
export function AgendaView({ day, onDay, query = '', top = 0, bottom = 0, ref, className }: AgendaViewProps & { className?: string }) {
  const { index, now, selected, open } = useCalendar()
  const { t, monthYear, longDay } = useI18n()
  const scroller = useRef<HTMLDivElement>(null)
  const today = dayOf(now)
  const [middle] = useState(day)
  const all = useMemo(() => {
    const byDay = new Map<number, Occurrence[]>()
    const put = (d: number, o: Occurrence) => {
      const list = byDay.get(d)
      if (list) list.push(o)
      else byDay.set(d, [o])
    }
    for (const o of index.days(middle - REACH, middle + REACH)) {
      const from = Math.max(middle - REACH, dayOf(o.start))
      put(from, o)
      // what goes on today stands with today, too
      if (from < today && lastDayOf(o) >= today) put(today, o)
    }
    return byDay
  }, [index, middle, today])
  const days = useMemo((): Day[] => {
    const words = fold(query).split(/\s+/).filter(Boolean)
    const list: Day[] = [...all].map(([d, os]) => ({ day: d, list: words.length ? os.filter((o) => dayOf(o.start) === d && matches(o, words)) : os })).filter((x) => x.list.length)
    // today is always there, so one sees where one is
    if (!words.length && list.length && !all.has(today)) list.push({ day: today, list: [] })
    list.sort((a, b) => b.day - a.day)
    list.forEach((x, i) => {
      const above = list[i - 1], month = !above || monthStart(above.day) !== monthStart(x.day)
      x.mark = !words.length && x.day === today
      x.month = month
      x.opens = month || x.mark
      if (above) above.closes = x.opens
    })
    if (list.length) list[list.length - 1].closes = true
    return list
  }, [all, query, today])
  const indexOf = (d: number) => {
    const i = days.findIndex((x) => x.day <= d)
    return i < 0 ? days.length - 1 : i
  }
  const guess = (x: Day) => (x.month ? 20 : 0) + (x.mark ? 36 : 0) + (x.closes ? 16 : 0) + 16 + Math.max(44, x.list.reduce((h, o) => h + 48 + (o.event.place ? 16 : 0) + (o.event.people?.length ? 30 : 0), 0))

  // eslint-disable-next-line react-hooks/incompatible-library
  const rows = useVirtualizer({
    count: days.length,
    getScrollElement: () => scroller.current,
    getItemKey: (i) => days[i].day,
    estimateSize: (i) => guess(days[i]),
    overscan: 4,
    paddingStart: top,
    paddingEnd: bottom,
    scrollPaddingStart: top + PEEK,
    initialOffset: () => Math.max(0, days.slice(0, indexOf(day)).reduce((y, x) => y + guess(x), 0) - PEEK),
  })
  const reported = useRef(day)
  const report = () => {
    const first = rows.getVirtualItemForOffset((scroller.current?.scrollTop ?? 0) + top + PEEK + 8)
    const d = first && days[first.index]?.day
    if (d !== undefined && d !== reported.current) onDay?.((reported.current = d))
  }
  const { begin, gliding } = useGlideTo(scroller, report)
  useImperativeHandle(ref, () => ({
    goTo: (d, smooth = true) => {
      const far = Math.abs(d - (days[rows.range?.startIndex ?? 0]?.day ?? d)) > 40
      begin()
      rows.scrollToIndex(indexOf(d), { align: 'start', behavior: smooth && !far ? 'smooth' : 'auto' })
    },
  }))
  useInSight(scroller, selected, top, bottom)
  return (
    <div ref={scroller} data-slot="agenda-view" onScroll={() => gliding() || report()} className={cn('h-full overflow-y-auto overscroll-contain bg-[#fafafa] dark:bg-background', className)}>
      {days.length === 0 && (
        <div className="cal-pop flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
          <CalendarX2 className="size-10" strokeWidth={1.5} />
          <p className="font-medium">{t.noEvents}</p>
        </div>
      )}
      <div className="relative mx-auto max-w-2xl" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((v) => {
          const { day: d, list, month, opens, closes, mark } = days[v.index]
          return (
            <section key={v.key} data-index={v.index} ref={rows.measureElement} aria-label={longDay(d)} className={cn('absolute inset-x-0 px-3', closes && 'pb-4')} style={{ transform: `translateY(${v.start}px)` }}>
              {mark && (
                <div role="separator" aria-label={t.today} className="flex h-9 items-start gap-3 pt-0.5">
                  <span className="rounded-full bg-red-500 px-2.5 py-1 text-xs leading-none font-semibold text-white">{t.today}</span>
                  <span className="pt-1 text-xs leading-none font-medium text-red-600 dark:text-red-400">{longDay(d)}</span>
                  <span className="mt-2.5 h-px flex-1 bg-red-500/50" />
                </div>
              )}
              {month && <h3 className="mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{monthYear(d)}</h3>}
              <div className={cn('flex items-start gap-1.5 border-x border-black/6 bg-background p-2 pr-1.5 dark:border-white/10', opens ? 'rounded-t-2xl border-t' : 'border-t border-t-border/70', closes && 'rounded-b-2xl border-b shadow-xs')}>
                <DayTile date={isoDay(d)} className="mt-0.5 ml-1" />
                <div className="min-w-0 flex-1">
                  {list.map((o) => (
                    <div key={o.key}>
                      <AgendaRow o={o} selected={selected === o.key} onClick={() => open(o)} />
                      {!o.recurring && !!o.event.phases?.length && <PhaseList phases={o.event.phases} color={o.color} compact />}
                    </div>
                  ))}
                  {!list.length && <p className="flex h-12 items-center px-2 text-sm text-muted-foreground">{t.noEvents}</p>}
                </div>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
