import { Check, Link, MapPin, MapPinPlus } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { livePlaces, placeCategories, placesByCategory } from '@/model/places'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'

/** The big map's button for places: which are shown, and adding one. */
export function PlacesMenu({ onAdd, onPaste, className }: { onAdd: () => void; onPaste: () => void; className?: string }) {
  const { doc } = useApp()
  const { show, categories } = useUi((s) => s.mapPlaces)
  const set = (mapPlaces: { show: boolean; categories: string[] }) => useUi.getState().set({ mapPlaces })
  const by = placesByCategory(doc)
  const used = placeCategories(doc, 'place').filter((c) => by.has(c.id))
  const all = show && !categories.length
  const toggle = (id: string) => {
    const next = !show ? [id] : categories.includes(id) ? categories.filter((c) => c !== id) : [...categories, id]
    set({ show: true, categories: next })
  }
  const check = (on: boolean) => <span className="flex w-4 justify-center">{on && <Check />}</span>
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex items-center justify-center', className, show && categories.length > 0 && 'text-[#0a84ff]', !show && 'opacity-50')} title="Orte" aria-label="Orte">
        <MapPin />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={onAdd}>
          <span className="flex w-4 justify-center">
            <MapPinPlus />
          </span>
          Ort hinzufügen
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onPaste}>
          <span className="flex w-4 justify-center">
            <Link />
          </span>
          Ort aus Link hinzufügen…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem closeOnClick={false} onClick={() => set({ show: true, categories: [] })}>
          {check(all)}
          <span className="flex-1">Alle Orte</span>
          <span className="text-xs text-muted-foreground tabular-nums">{livePlaces(doc).length}</span>
        </DropdownMenuItem>
        <DropdownMenuItem closeOnClick={false} onClick={() => set({ show: false, categories: [] })}>
          {check(!show)}
          Keine Orte
        </DropdownMenuItem>
        {used.length > 0 && <DropdownMenuSeparator />}
        {used.map((c) => (
          <DropdownMenuItem key={c.id} closeOnClick={false} onClick={() => toggle(c.id)}>
            {check(show && categories.includes(c.id))}
            <span className="w-5 text-center text-base leading-none">{c.emoji}</span>
            <span className="min-w-0 flex-1 truncate">{c.label}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{by.get(c.id)!.length}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
