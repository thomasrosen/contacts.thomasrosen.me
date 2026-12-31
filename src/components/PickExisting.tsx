import { useState, type ReactNode } from 'react'
import { tr } from '@/i18n'
import { Plus, Search } from '@/components/icons'
import { cn } from '@/lib/utils'
import { fieldBox } from './Grouped'

export type Existing = { id: string; title: string; sub?: string; icon?: ReactNode }

/** In a group: choose something that is there already, by typing. `find` gives what fits; `onNew`: what was typed can also be made new. */
export function PickExisting({ placeholder, empty, find, onPick, onNew, onDone }: { placeholder: string; empty: string; find: (query: string) => Existing[]; onPick: (id: string) => void; onNew?: (title: string) => void; onDone: () => void }) {
  const [q, setQ] = useState('')
  const hits = find(q).slice(0, 8), name = q.trim()
  return (
    <div className="grid gap-1 p-3">
      <div className="flex items-center gap-2">
        <label className={cn(fieldBox, 'flex h-9 min-w-0 flex-1 items-center gap-2 px-2 focus-within:ring-2 focus-within:ring-ring/40')}>
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input autoFocus className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="shrink-0 px-1 text-sm text-primary" onClick={onDone}>
          {tr('common.cancel')}
        </button>
      </div>
      {hits.map((x) => (
        <button key={x.id} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => (onPick(x.id), onDone())}>
          {x.icon}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{x.title}</span>
            {x.sub && <span className="block truncate text-xs text-muted-foreground">{x.sub}</span>}
          </span>
        </button>
      ))}
      {onNew && name && (
        <button className="flex items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm text-primary hover:bg-muted" onClick={() => (onNew(name), onDone())}>
          <Plus className="size-4" /> {tr('placeParts.create-named', { q: name })}
        </button>
      )}
      {!hits.length && !(onNew && name) && <p className="p-2 text-sm text-muted-foreground">{empty}</p>}
    </div>
  )
}
