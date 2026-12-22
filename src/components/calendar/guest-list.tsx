import { Check, CircleHelp, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { AddRowContent, addRowClass, Group, RemoveButton } from '@/components/Grouped'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { Face } from './face-stack'
import { useI18n } from './lib/i18n'
import { spring } from './lib/motion'
import type { CalendarPerson } from './lib/types'

const STATUS = { yes: { icon: Check, look: 'bg-[#34C759]' }, maybe: { icon: CircleHelp, look: 'bg-amber-500' }, no: { icon: X, look: 'bg-red-500' } }

/** Someone in a list, with their answer as a mark on the picture. */
export function PersonRow({ person, onRemove, detail }: { person: CalendarPerson; onRemove?: () => void; detail?: string }) {
  const { t } = useI18n()
  const status = person.status && STATUS[person.status]
  return (
    <div data-slot="person-row" className="flex items-center gap-3 px-3 py-2 [&>button]:mt-0">
      {onRemove && <RemoveButton title={`${t.clear}: ${person.name}`} onClick={onRemove} />}
      <span className="relative">
        <Face person={person} size={32} />
        {status && (
          <span className={cn('absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full text-white ring-2 ring-background', status.look)}>
            <status.icon className="size-2.5" strokeWidth={3.5} />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
    </div>
  )
}

const FIRST = 5

/** Who is invited or was there. With `onChange` people can be added (from `everyone`) and removed. */
export function GuestList({ people, host, everyone = [], onChange }: { people: CalendarPerson[]; host?: CalendarPerson; everyone?: CalendarPerson[]; onChange?: (people: CalendarPerson[]) => void }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const shown = all || people.length <= FIRST + 1 ? people : people.slice(0, FIRST)
  const free = everyone.filter((p) => !people.some((x) => x.id === p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const add = (p: CalendarPerson) => {
    onChange?.([...people, p])
    setQ('')
  }
  return (
    <Group title={people.length ? `${t.event.guests} (${people.length})` : t.event.guests}>
      <AnimatePresence initial={false}>
        {shown.map((p) => (
          <motion.div key={p.id} layout="position" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} className="overflow-hidden">
            <PersonRow person={p} detail={p.id === host?.id ? t.event.host : undefined} onRemove={onChange && (() => onChange(people.filter((x) => x.id !== p.id)))} />
          </motion.div>
        ))}
      </AnimatePresence>
      {shown.length < people.length && (
        <button type="button" className={cn(addRowClass, 'text-muted-foreground')} onClick={() => setAll(true)}>
          +{people.length - shown.length}
        </button>
      )}
      {onChange && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger className={addRowClass}>
            <AddRowContent label={t.event.addGuest} />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 gap-1.5 rounded-2xl">
            <Input autoFocus value={q} placeholder={t.search} aria-label={t.search} className="h-9 border-0 bg-muted/60 text-base shadow-none" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && free[0] && add(free[0])} />
            <div className="max-h-64 overflow-y-auto overscroll-contain">
              {free.map((p) => (
                <button key={p.id} type="button" onClick={() => add(p)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted">
                  <Face person={p} size={26} /> <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </Group>
  )
}
