import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { matchesName } from '@/model/filter'
import { collator, displayName, kindOf, liveThings, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { KIND } from '@/model/schema'
import { AddRowContent, addRowClass, appleGreen } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

/**
 * "+ …" row that opens a searchable list of people (and organisations). With onCreate, a typed
 * name that is not in the list can be created right away.
 */
export function PersonPicker({
  label,
  exclude,
  kinds,
  onPick,
  onCreate,
  onCreateOrg,
  defaultOpen = false,
  onClose,
}: {
  label: string
  exclude: string[]
  kinds: string[]
  onPick: (id: string) => void
  onCreate?: (name: string) => void
  /** offered next to onCreate where a new organisation fits as well */
  onCreateOrg?: (name: string) => void
  defaultOpen?: boolean
  onClose?: () => void
}) {
  const { doc } = useApp()
  const [open, setOpen] = useState(defaultOpen)
  const [q, setQ] = useState('')
  // only while the picker is open (it sits in every editor; the list can be long)
  const items = (open ? liveThings(doc) : [])
    .filter(([id, t]) => kinds.includes(kindOf(t)) && !exclude.includes(id) && matchesName(t, q))
    .map(([id, t]) => ({ id, t, name: displayName(t) }))
    .sort((a, b) => collator.compare(a.name, b.name))
    .slice(0, 50)
    .map((x) => ({ ...x, sub: kindOf(x.t) === KIND.org ? orgSubInfo(doc, x.id, x.t) : personSubInfo(doc, x.id, x.t) }))
  const name = q.trim().replace(/\s+/g, ' ')
  const exact = items.some((i) => i.name.toLowerCase() === name.toLowerCase())
  const createRow = (label: string, create: (name: string) => void) => (
    <button
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
      onClick={() => {
        setOpen(false)
        setQ('')
        create(name)
      }}
    >
      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${appleGreen}`}>
        <Plus className="size-4" />
      </span>
      <span className="min-w-0 break-words">{label}</span>
    </button>
  )
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) onClose?.()
      }}
    >
      <PopoverTrigger className={addRowClass}>
        <AddRowContent label={label} />
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <Input autoFocus placeholder="Name suchen…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
        <div className="max-h-64 overflow-y-auto">
          {items.map(({ id, t, name, sub }) => (
            <button
              key={id}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => {
                setOpen(false)
                setQ('')
                onPick(id)
              }}
            >
              <ThingAvatar thing={t} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{name}</span>
                {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
              </span>
            </button>
          ))}
          {onCreate && name && !exact && createRow(onCreateOrg ? `„${name}“ als Person anlegen` : `„${name}“ neu anlegen`, onCreate)}
          {onCreateOrg && name && !exact && createRow(`„${name}“ als Organisation anlegen`, onCreateOrg)}
          {!items.length && !(onCreate && name) && <p className="p-2 text-sm text-muted-foreground">{onCreate ? 'Namen eintippen, um etwas Neues anzulegen.' : 'Keine Treffer.'}</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
