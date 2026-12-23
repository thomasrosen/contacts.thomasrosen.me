import { Check, Layers, User } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { liveThings } from '@/model/ops'
import { orgCategories, orgsByCategory } from '@/model/places'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'

/** What the big map shows: people, and organisations (all, none, or some categories). */
export function MapLayersMenu({ className }: { className?: string }) {
  const { doc } = useApp()
  const shown = useUi((s) => s.mapShow)
  const { orgs, categories } = shown
  const set = (p: Partial<typeof shown>) => useUi.getState().set({ mapShow: { ...shown, ...p } })
  const by = orgsByCategory(doc)
  const used = orgCategories(doc).filter((c) => by.has(c.id))
  const toggle = (id: string) => set({ orgs: true, categories: !orgs ? [id] : categories.includes(id) ? categories.filter((c) => c !== id) : [...categories, id] })
  const item = (key: string, on: boolean, icon: ReactNode, label: string, onClick: () => void, count?: number) => (
    <DropdownMenuItem key={key} role="menuitemcheckbox" aria-checked={on} closeOnClick={false} onClick={onClick}>
      <span className="flex w-4 justify-center">{on && <Check />}</span>
      {icon && <span className="flex w-5 justify-center text-base leading-none">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
    </DropdownMenuItem>
  )
  const partly = !shown.people || !orgs || categories.length > 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex items-center justify-center', className, partly && 'text-[#0a84ff]')} title="Was die Karte zeigt" aria-label="Was die Karte zeigt">
        <Layers />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {item('people', shown.people, <User />, 'Personen', () => set({ people: !shown.people }))}
        <DropdownMenuSeparator />
        {item('all', orgs && !categories.length, null, 'Alle Organisationen', () => set({ orgs: true, categories: [] }), liveThings(doc, KIND.org).length)}
        {item('none', !orgs, null, 'Keine Organisationen', () => set({ orgs: false, categories: [] }))}
        {used.length > 0 && <DropdownMenuSeparator />}
        {used.map((c) => item(c.id, orgs && categories.includes(c.id), c.emoji, c.label, () => toggle(c.id), by.get(c.id)!.length))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
