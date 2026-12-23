import { Building2, Check, Layers, User } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { livePlaces, placeCategories, placesByCategory } from '@/model/places'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'

/** What the big map shows: people, organisations, places (all, none, or some categories). */
export function MapLayersMenu({ className }: { className?: string }) {
  const { doc } = useApp()
  const shown = useUi((s) => s.mapShow)
  const { show, categories } = useUi((s) => s.mapPlaces)
  const set = useUi.getState().set
  const by = placesByCategory(doc)
  const used = placeCategories(doc, 'place').filter((c) => by.has(c.id))
  const toggle = (id: string) => {
    const next = !show ? [id] : categories.includes(id) ? categories.filter((c) => c !== id) : [...categories, id]
    set({ mapPlaces: { show: true, categories: next } })
  }
  const item = (key: string, on: boolean, icon: ReactNode, label: string, onClick: () => void, count?: number) => (
    <DropdownMenuItem key={key} role="menuitemcheckbox" aria-checked={on} closeOnClick={false} onClick={onClick}>
      <span className="flex w-4 justify-center">{on && <Check />}</span>
      {icon && <span className="flex w-5 justify-center text-base leading-none">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
    </DropdownMenuItem>
  )
  const partly = !shown.people || !shown.orgs || !show || categories.length > 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex items-center justify-center', className, partly && 'text-[#0a84ff]')} title="Was die Karte zeigt" aria-label="Was die Karte zeigt">
        <Layers />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {item('people', shown.people, <User />, 'Personen', () => set({ mapShow: { ...shown, people: !shown.people } }))}
        {item('orgs', shown.orgs, <Building2 />, 'Organisationen', () => set({ mapShow: { ...shown, orgs: !shown.orgs } }))}
        <DropdownMenuSeparator />
        {item('all', show && !categories.length, null, 'Alle Orte', () => set({ mapPlaces: { show: true, categories: [] } }), livePlaces(doc).length)}
        {item('none', !show, null, 'Keine Orte', () => set({ mapPlaces: { show: false, categories: [] } }))}
        {used.length > 0 && <DropdownMenuSeparator />}
        {used.map((c) => item(c.id, show && categories.includes(c.id), c.emoji, c.label, () => toggle(c.id), by.get(c.id)!.length))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
