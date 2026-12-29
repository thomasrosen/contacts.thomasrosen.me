import { tr } from '@/i18n'
import { PickRow } from '@/components/ListRow'
import { Plus } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { thingRank } from '@/model/fuzzy'
import { collator, kindOf, liveThings } from '@/model/ops'
import { AddRowContent, addRowClass, appleGreen, useReadOnly } from './Grouped'
import { Mark } from './Mark'
import { ThingIcon, thingSub, thingTitle } from './photo/things'

/** What the one picked is there, asked after the name ("Visited", "Lived"). */
export type PickerChoice = { value: string; label: string; mark?: string }

/**
 * "+ …" row that opens a searchable list of people (and organisations). With onCreate, a typed
 * name that is not in the list can be created right away. With choices, one of them is asked for next.
 */
export function PersonPicker({
  label,
  exclude,
  first,
  kinds,
  choices,
  onPick,
  onCreate,
  onCreateOrg,
  defaultOpen = false,
  onClose,
  triggerClass,
  trigger,
  action,
}: {
  label: string
  exclude: string[]
  /** the most likely ones, on top in this order */
  first?: () => string[]
  kinds: string[]
  choices?: PickerChoice[]
  onPick: (id: string, choice?: string) => void
  onCreate?: (name: string, choice?: string) => void
  /** offered next to onCreate where a new organisation fits as well */
  onCreateOrg?: (name: string) => void
  defaultOpen?: boolean
  onClose?: () => void
  /** instead of the green plus row */
  triggerClass?: string
  trigger?: ReactNode
  /** something else to do with it than picking somebody, at the end */
  action?: { label: string; icon: ReactNode; run: () => void }
}) {
  const { doc } = useApp()
  const read = useReadOnly()
  const [open, setOpen] = useState(defaultOpen)
  const [q, setQ] = useState('')
  /** picked or typed, waiting for its choice */
  const [next, setNext] = useState<{ name: string; then: (choice?: string) => void } | null>(null)
  const finish = (name: string, then: (choice?: string) => void) => {
    if (choices?.length) return setNext({ name, then })
    setOpen(false)
    setQ('')
    then()
  }
  if (read) return null
  // only while the picker is open (it sits in every editor; the list can be long)
  const likely = open && !next ? (first?.() ?? []) : []
  const items = (open ? liveThings(doc) : [])
    .flatMap(([id, t]) => {
      const rank = kinds.includes(kindOf(t)) && !exclude.includes(id) ? thingRank(t, q) : null
      return rank === null ? [] : [{ id, t, rank, likely: likely.includes(id) ? likely.indexOf(id) : Infinity, name: thingTitle(doc, id) }]
    })
    .sort((a, b) => a.rank - b.rank || (a.likely === b.likely ? 0 : a.likely - b.likely) || collator.compare(a.name, b.name))
    .slice(0, 50)
    .map((x) => ({ ...x, sub: thingSub(doc, x.id) }))
  const name = q.trim().replace(/\s+/g, ' ')
  const exact = items.some((i) => i.name.toLowerCase() === name.toLowerCase())
  const createRow = (label: string, create: (name: string, choice?: string) => void) => (
    <PickRow
      onClick={() => finish(name, (choice) => create(name, choice))}
    >
      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${appleGreen}`}>
        <Plus className="size-4" />
      </span>
      <span className="min-w-0 break-words">{label}</span>
    </PickRow>
  )
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setNext(null)
        else onClose?.()
      }}
    >
      <PopoverTrigger className={triggerClass ?? addRowClass} aria-label={label}>
        {trigger ?? <AddRowContent label={label} />}
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        {next ? (
          <>
            <p className="truncate px-2 pt-1 pb-1.5 text-sm font-medium">{next.name}</p>
            <div className="max-h-80 overflow-y-auto">
              {choices?.map((c) => (
                <button
                  key={c.value}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    setOpen(false)
                    setQ('')
                    next.then(c.value)
                  }}
                >
                  <Mark mark={c.mark} className="w-6 shrink-0 text-center text-base leading-none" />
                  <span className="min-w-0 truncate">{c.label}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <Input autoFocus placeholder={tr('personPicker.search')} value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
            <div className="max-h-64 overflow-y-auto">
              {items.map(({ id, name, sub, likely }, i) => (
                <button
                  key={id}
                  className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted', !q.trim() && i > 0 && likely === Infinity && items[i - 1].likely < Infinity && 'mt-4')}
                  onClick={() => finish(name, (choice) => onPick(id, choice))}
                >
                  <ThingIcon id={id} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{name}</span>
                    {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                  </span>
                </button>
              ))}
              {onCreate && name && !exact && createRow(onCreateOrg ? tr('personPicker.create-person', { name }) : tr('common.create-named', { name }), onCreate)}
              {onCreateOrg && name && !exact && createRow(tr('personPicker.create-org', { name }), onCreateOrg)}
              {!items.length && !(onCreate && name) && <p className="p-2 text-sm text-muted-foreground">{onCreate ? tr('personPicker.type-name') : tr('common.no-results-dot')}</p>}
            </div>
            {action && (
              <button className="mt-2 flex w-full shrink-0 items-center gap-2 border-t px-2 pt-3 pb-1.5 text-left text-sm font-medium text-destructive hover:opacity-80 [&_svg]:size-4.5" onClick={action.run}>
                <span className="flex w-6 justify-center">{action.icon}</span>
                {action.label}
              </button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
