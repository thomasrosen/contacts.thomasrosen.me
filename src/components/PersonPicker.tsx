import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { matchesName } from '@/model/filter'
import { displayName, kindOf, liveThings } from '@/model/ops'
import { AddRowContent, addRowClass } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

/** "+ …" row that opens a searchable list of people (and organisations). */
export function PersonPicker({ label, exclude, kinds, onPick }: { label: string; exclude: string[]; kinds: string[]; onPick: (id: string) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const items = liveThings(doc)
    .filter(([id, t]) => kinds.includes(kindOf(t)) && !exclude.includes(id) && matchesName(t, q))
    .map(([id, t]) => ({ id, t, name: displayName(t) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .slice(0, 50)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={addRowClass}>
        <AddRowContent label={label} />
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <Input autoFocus placeholder="Name suchen…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
        <div className="max-h-64 overflow-y-auto">
          {items.map(({ id, t, name }) => (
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
              <span className="truncate">{name}</span>
              {kindOf(t) === 'org' && <span className="ml-auto text-xs text-muted-foreground">Organisation</span>}
            </button>
          ))}
          {!items.length && <p className="p-2 text-sm text-muted-foreground">Keine Treffer.</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
