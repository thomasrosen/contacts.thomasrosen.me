import { Check, ChevronDown, Plus, Settings2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { categoryOf, categoryUsage, createCategory, liveCategories, softDeleteCategory, updateCategory } from '@/model/ops'
import { PALETTE } from '@/model/schema'
import { cn } from '@/lib/utils'

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
)

/** Dropdown to pick a category (with "new" and "manage" entries). */
export function CategoryPicker({ value, onChange, className }: { value: string; onChange: (id: string) => void; className?: string }) {
  const { doc, user, openCategories } = useApp()
  const [creating, setCreating] = useState(false)
  const cat = categoryOf(doc, value)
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
        <DropdownMenuContent className="w-60">
          {liveCategories(doc).map(([id, c]) => (
            <DropdownMenuItem key={id} onClick={() => onChange(id)}>
              <Dot color={c.get('color') as string} />
              <span className="flex-1 truncate">{c.get('label') as string}</span>
              {id === value && <Check />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCreating(true)}>
            <Plus /> Neue Kategorie…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={openCategories}>
            <Settings2 /> Kategorien verwalten…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewCategoryDialog
        open={creating}
        onOpenChange={setCreating}
        onCreate={(label, color) => onChange(createCategory(doc, user, label, color))}
      />
    </>
  )
}

export function NewCategoryDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onCreate: (label: string, color: string) => void
}) {
  const [label, setLabel] = useState('')
  const [color, setColor] = useState(PALETTE[1])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Neue Kategorie</DialogTitle>
          <DialogDescription>Einseitig formulieren, so dass „A … B“ einen Satz ergibt, z. B. „arbeitet bei“, „ist Partner:in von“.</DialogDescription>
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

/** Manage the address book's categories: rename, recolour, add, delete. */
export function CategoriesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kategorien</DialogTitle>
          <DialogDescription>Gelten für das ganze Adressbuch. Einseitig formulieren: „A kennt B“.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] gap-2 overflow-y-auto">
          {liveCategories(doc).map(([id, c]) => {
            const used = categoryUsage(doc, id)
            return (
              <div key={id} className="flex items-center gap-2">
                <ColorSwatch value={c.get('color') as string} onChange={(v) => updateCategory(doc, user, id, 'color', v)} />
                <Input value={c.get('label') as string} onChange={(e) => updateCategory(doc, user, id, 'label', e.target.value)} />
                <span className="w-8 text-right text-xs text-muted-foreground tabular-nums" title="Verwendungen">
                  {used}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Kategorie löschen"
                  onClick={() => {
                    if (used && !confirm(`„${c.get('label')}“ wird ${used}× verwendet. Diese Verbindungen werden ausgeblendet. Trotzdem löschen?`)) return
                    softDeleteCategory(doc, user, id)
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
