import { useVirtualizer } from '@tanstack/react-virtual'
import { CalendarX2 } from 'lucide-react'
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { Group } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { AgendaRow } from './agenda-row'
import { useCalendar } from './calendar-context'
import { useI18n } from './lib/i18n'
import { lastDayOf } from './lib/layout'
import { dayOf } from './lib/time'
import { useGlideTo } from './lib/use-glide-to'
import type { Occurrence } from './lib/types'

export type AgendaViewHandle = { goTo: (day: number, smooth?: boolean) => void }
export type AgendaViewProps = { day: number; onDay?: (day: number) => void; query?: string; top?: number; bottom?: number; ref?: Ref<AgendaViewHandle> }

/** Days that are listed to both sides. */
const REACH = 500
const HEAD = 40, ROW = 52, GAP = 16

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const matches = (o: Occurrence, words: string[]) => {
  const { title, place, people, note } = o.event
  const text = fold([title, place?.name, place?.address, note, ...(people ?? []).map((p) => p.name)].filter(Boolean).join(' '))
  return words.every((w) => text.includes(w))
}

/** All events one below the other, day by day. `query` leaves only those that match. */
export function AgendaView({ day, onDay, query = '', top = 0, bottom = 0, ref, className }: AgendaViewProps & { className?: string }) {
  const { index, now, selected, open } = useCalendar()
  const { t, longDay, relativeDay } = useI18n()
  const scroller = useRef<HTMLDivElement>(null)
  const today = dayOf(now)
  const [middle] = useState(day)
  const all = useMemo(() => {
    const byDay = new Map<number, Occurrence[]>()
    for (const o of index.days(middle - REACH, middle + REACH)) {
      // on every day it touches
      const from = dayOf(o.start), to = lastDayOf(o)
      for (let d = Math.max(from, middle - REACH); d <= Math.min(to, middle + REACH); d++) {
        const list = byDay.get(d)
        if (list) list.push(o)
        else byDay.set(d, [o])
      }
    }
    return byDay
  }, [index, middle])
  const days = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean)
    const list = words.length ? [...all].map(([d, os]) => ({ day: d, list: os.filter((o) => dayOf(o.start) === d && matches(o, words)) })).filter((x) => x.list.length) : [...all].map(([d, os]) => ({ day: d, list: os }))
    // today is always there, so one sees where one is
    if (!words.length && list.length && !all.has(today)) list.push({ day: today, list: [] })
    return list.sort((a, b) => a.day - b.day)
  }, [all, query, today])
  const indexOf = (d: number) => Math.max(0, days.findIndex((x) => x.day >= d))

  // eslint-disable-next-line react-hooks/incompatible-library
  const rows = useVirtualizer({
    count: days.length,
    getScrollElement: () => scroller.current,
    getItemKey: (i) => days[i].day,
    estimateSize: (i) => HEAD + Math.max(1, days[i].list.length) * ROW + GAP,
    overscan: 4,
    paddingStart: top,
    paddingEnd: bottom,
    scrollPaddingStart: top,
    initialOffset: () => days.slice(0, indexOf(day)).reduce((y, d) => y + HEAD + Math.max(1, d.list.length) * ROW + GAP, 0),
  })
  const reported = useRef(day)
  const report = () => {
    const first = rows.getVirtualItemForOffset((scroller.current?.scrollTop ?? 0) + top + 8)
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
          const { day: d, list } = days[v.index]
          const near = relativeDay(d, today)
          return (
            <section key={v.key} data-index={v.index} ref={rows.measureElement} className="absolute inset-x-0" style={{ transform: `translateY(${v.start}px)` }}>
              <h3 className="flex h-10 items-center gap-2 px-6 text-sm">
                {near && <span className={cn('font-semibold', d === today && 'rounded-full bg-red-500 px-2.5 py-1 text-xs leading-none text-white')}>{near}</span>}
                <span className={cn('font-medium', (near || d < today) && 'font-normal text-muted-foreground')}>{longDay(d)}</span>
                {d === today && <span className="h-px flex-1 bg-red-500/40" />}
              </h3>
              <Group>
                {list.length ? list.map((o) => <AgendaRow key={o.key} o={o} day={d} selected={selected === o.key} past={o.end < now} onClick={() => open(o)} />) : <p className="px-3 py-3 text-sm text-muted-foreground">{t.noEvents}</p>}
              </Group>
            </section>
          )
        })}
      </div>
    </div>
  )
}
