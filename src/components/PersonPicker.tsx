import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { matchesName } from '@/model/filter'
import { displayName, isDeleted } from '@/model/ops'
import { getRoots } from '@/model/schema'
import { PersonAvatar } from './PersonAvatar'
import { AddRowContent, addRowClass } from './PersonEditor'

/** "+ …" row that opens a searchable list of people. */
export function PersonPicker({ label, exclude, onPick }: { label: string; exclude: string[]; onPick: (id: string) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const people = [...getRoots(doc).persons.entries()]
    .filter(([id, p]) => !isDeleted(p) && !exclude.includes(id) && matchesName(p, q))
    .map(([id, p]) => ({ id, p, name: displayName(p) }))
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
          {people.map(({ id, p, name }) => (
            <button
              key={id}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              onClick={() => {
                setOpen(false)
                setQ('')
                onPick(id)
              }}
            >
              <PersonAvatar person={p} size={24} />
              <span className="truncate">{name}</span>
            </button>
          ))}
          {!people.length && <p className="p-2 text-sm text-muted-foreground">Keine Treffer.</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
