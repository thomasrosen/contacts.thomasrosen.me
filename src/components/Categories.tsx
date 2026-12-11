import { Check, ChevronDown, Plus, Settings2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { categoryOf, categoryUsage, createCategory, getThing, liveCategories, setVal, softDeleteThing } from '@/model/ops'
import { PALETTE } from '@/model/schema'
import { cn } from '@/lib/utils'

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
)

const TARGETS = [
  { key: 'person', label: 'Personen' },
  { key: 'org', label: 'Organisationen' },
  { key: '', label: 'beides' },
]

/** Dropdown to pick a category (with "new" and "manage" entries). target: person ↔ person or person ↔ org. */
export function CategoryPicker({ value, onChange, target, className }: { value: string; onChange: (id: string) => void; target: 'person' | 'org'; className?: string }) {
  const { doc, user, openCategories } = useApp()
  const [creating, setCreating] = useState(false)
  const cat = categoryOf(doc, value)
  const cats = liveCategories(doc, target)
  const fitting = cats.filter((c) => !c.target || c.target === target)
  const others = cats.filter((c) => c.target && c.target !== target)
  const item = (c: (typeof cats)[number]) => (
    <DropdownMenuItem key={c.id} onClick={() => onChange(c.id)}>
      <Dot color={c.color} />
      <span className="flex-1 truncate">{c.label}</span>
      {c.id === value && <Check />}
    </DropdownMenuItem>
  )
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" className={cn('justify-between gap-2', className)} />}>
          <span className="flex min-w-0 items-center gap-2">
            <Dot color={cat.color} />
            <span className="truncate">{cat.label}</span>
          </span>
          <ChevronDown className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-64">
          {fitting.map(item)}
          {others.length > 0 && (
            <DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Weitere</DropdownMenuLabel>
              {others.map(item)}
            </DropdownMenuGroup>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCreating(true)}>
            <Plus /> Neue Kategorie…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={openCategories}>
            <Settings2 /> Kategorien verwalten…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewCategoryDialog open={creating} onOpenChange={setCreating} onCreate={(label, color) => onChange(createCategory(doc, user, label, color, target))} />
    </>
  )
}

export function NewCategoryDialog({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (o: boolean) => void; onCreate: (label: string, color: string) => void }) {
  const [label, setLabel] = useState('')
  const [color, setColor] = useState(PALETTE[1])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Neue Kategorie</DialogTitle>
          <DialogDescription>Einseitig formulieren, so dass „A … B“ einen Satz ergibt, z. B. „ist Partner:in von“, „arbeitet bei“.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!label.trim()) return
            onCreate(label.trim(), color)
            setLabel('')
            onOpenChange(false)
          }}
        >
          <div className="flex items-center gap-2">
            <ColorSwatch value={color} onChange={setColor} />
            <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="z. B. ist befreundet mit" />
          </div>
          <Button type="submit" disabled={!label.trim()}>
            Anlegen
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ColorSwatch({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <label className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-foreground/10" style={{ background: value }} title="Farbe ändern">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
    </label>
  )
}

/** Manage the address book's categories: rename, recolour, choose what they connect, delete. */
export function CategoriesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Kategorien</DialogTitle>
          <DialogDescription>Gelten für das ganze Adressbuch. Einseitig formulieren: „A kennt B“, „A arbeitet bei B“.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-2 overflow-y-auto">
          {liveCategories(doc).map((c) => {
            const t = getThing(doc, c.id)!
            const used = categoryUsage(doc, c.id)
            return (
              <div key={c.id} className="flex items-center gap-2">
                <ColorSwatch value={c.color} onChange={(v) => setVal(doc, user, t, 'color', v)} />
                <Input value={c.label} onChange={(e) => setVal(doc, user, t, 'label', e.target.value)} />
                <select
                  className="h-8 shrink-0 rounded-md border bg-background px-1.5 text-xs"
                  value={c.target ?? ''}
                  title="Verbindet Personen mit …"
                  onChange={(e) => setVal(doc, user, t, 'target', e.target.value)}
                >
                  {TARGETS.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </select>
                <span className="w-6 text-right text-xs text-muted-foreground tabular-nums" title="Verwendungen">
                  {used}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Kategorie löschen"
                  onClick={() => {
                    if (used && !confirm(`„${c.label}“ wird ${used}× verwendet. Diese Verbindungen werden ausgeblendet. Trotzdem löschen?`)) return
                    softDeleteThing(doc, user, c.id)
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            )
          })}
        </div>
        <Button variant="outline" onClick={() => setCreating(true)}>
          <Plus /> Neue Kategorie
        </Button>
        <NewCategoryDialog open={creating} onOpenChange={setCreating} onCreate={(l, col) => createCategory(doc, user, l, col)} />
      </DialogContent>
    </Dialog>
  )
}
