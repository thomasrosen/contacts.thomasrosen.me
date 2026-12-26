import { tr } from '@/i18n'
import { ChevronRight, EyeOff, History, RotateCcw, X } from '@/components/icons'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { daysBetween, isFullDate } from '@/model/events'
import { holidayWhere } from '@/model/holidays'
import { val } from '@/model/ops'
import { changeHoliday, holidayThing, makeHolidayThing, type AnyHoliday } from '@/model/ownHolidays'
import { goCalendar } from './calendarPlace'
import { DateInput } from './DateInput'
import { NotesGroup } from './EventEditor'
import { addRowClass, fieldBox, Group } from './Grouped'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** A calculated holiday: only what is changed about it is stored, for all years. */
export function HolidaySheet({ holiday, onClose }: { holiday: AnyHoliday; onClose: () => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const known = holiday.original ?? holiday, thing = holidayThing(doc, known.name)
  const [date, setDate] = useState(holiday.date)
  const name = val(thing, 'title'), where = holidayWhere(known, true)
  const change = (key: 'title' | 'shift' | 'hidden', v: string) => changeHoliday(doc, user, known.name, key, v)
  const move = (iso: string) => {
    setDate(iso)
    const by = isFullDate(iso) ? daysBetween(known.date, iso) : null
    // another year is still being typed
    if (by !== null && Math.abs(by) < 183) change('shift', by ? String(by) : '')
  }
  return (
    <SheetDialog onOpenChange={(open) => !open && onClose()} label={name || known.name} className="h-[min(640px,90dvh)] sm:max-w-md">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={onClose}>
              <X className="size-5" />
            </RoundButton>
          }
          title={name || known.name}
          subtitle={tr('common.holiday')}
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-2 pb-8">
          <Group title={tr('common.title')}>
            <div className="px-3 py-2">
              <Input value={name} placeholder={known.name} aria-label={tr('common.title')} onChange={(e) => change('title', e.target.value)} className={cn(fieldBox, 'h-9 border-0 px-2 font-medium shadow-none')} />
            </div>
          </Group>
          <Group title={tr('common.date')}>
            <div className="px-3 py-2">
              <DateInput value={date} onChange={move} />
            </div>
          </Group>
          {where && (
            <Group title={tr('holidaySheet.day-off')}>
              <p className="px-3 py-2.5 text-sm">{where}</p>
            </Group>
          )}
          <NotesGroup thing={thing} make={() => makeHolidayThing(doc, user, known.name)} placeholder={tr('common.note')} />
          <Group>
            <button
              className={addRowClass}
              onClick={() => {
                onClose()
                goCalendar({ mode: 'past', span: 'day', day: isFullDate(date) ? date : holiday.date })
              }}
            >
              <History className="size-4" />
              <span className="flex-1">{tr('common.look-back')}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
            {(name || val(thing, 'shift')) && (
              <button
                className={addRowClass}
                onClick={() => {
                  change('title', '')
                  change('shift', '')
                  setDate(known.date)
                }}
              >
                <RotateCcw className="size-4" />
                {tr('common.reset')}
              </button>
            )}
            <button
              className={cn(addRowClass, 'text-destructive')}
              onClick={() => {
                change('hidden', '1')
                onClose()
              }}
            >
              <EyeOff className="size-4" />
              {tr('common.hide')}
            </button>
          </Group>
        </div>
      </div>
    </SheetDialog>
  )
}
