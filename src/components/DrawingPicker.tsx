import { GlassButton } from '@/components/glass/GlassButton'
import { Check, ChevronDown, type IconType } from '@/components/icons'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { floatPill } from './MainViewSwitch'

/** search: everything it can be found by, only asked for while searching */
export type DrawingItem = { id: string; title: string; sub: string; search: () => string }

const norm = (x: string) => x.toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '')

/** Choose which family tree or organisation chart is shown; searchable by name or by anyone in it. */
export function DrawingPicker({ items, current, label, icon: Icon, placeholder, empty, onPick }: { items: DrawingItem[]; current: string; label: string; icon: IconType; placeholder: string; empty: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const words = norm(q).split(/\s+/).filter(Boolean)
  const shown = words.length
    ? items.filter((f) => {
        const hay = norm(f.search())
        return words.every((w) => hay.includes(w))
      })
    : items
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setQ('')
      }}
    >
      <PopoverTrigger render={<GlassButton className={cn(floatPill, 'max-w-[min(22rem,calc(100vw-2rem))] min-w-0 shrink')} />}>
        <Icon />
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown className="size-4! opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)] p-1.5">
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="mb-1 h-9 shrink-0" />
        <div className="max-h-[55vh] overflow-y-auto">
          {shown.map((f) => (
            <button
              key={f.id}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              onClick={() => {
                onPick(f.id)
                setOpen(false)
                setQ('')
              }}
            >
              <span className="flex w-4 shrink-0 justify-center">{f.id === current && <Check className="size-4" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block">{f.title}</span>
                <span className="block text-xs text-muted-foreground">{f.sub}</span>
              </span>
            </button>
          ))}
          {!shown.length && <p className="px-2 py-3 text-sm text-muted-foreground">{empty}</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}
