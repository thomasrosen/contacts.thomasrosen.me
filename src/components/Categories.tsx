import { Check, ChevronDown, Pipette, Plus, Settings2, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { COLOR_PAIRS, isNearWhite, mutedOf } from '@/model/colors'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { categoryOf, categoryUsage, createCategory, getThing, liveCategories, setVal, softDeleteThing, val } from '@/model/ops'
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
  const fitting = liveCategories(doc, target).filter((c) => !c.target || c.target === target)
  const item = (c: (typeof fitting)[number]) => (
    <DropdownMenuItem key={c.id} onClick={() => onChange(c.id)}>
      <Dot color={c.color} />
      <span className="flex-1 truncate">{c.label}</span>
      {c.id === value && <Check />}
    </DropdownMenuItem>
  )
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className={cn('justify-between gap-2', className)} />}>
          <span className="flex min-w-0 items-center gap-2">
            <Dot color={cat.color} />
            <span className="truncate">{cat.label}</span>
          </span>
          <ChevronDown className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-64">
          {fitting.map(item)}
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
  const [color, setColor] = useState(COLOR_PAIRS[6].vivid)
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

/** Colour picker: own colour (native picker) first, then colours in use, then suggestions. */
export function ColorSwatch({ value, onChange, title = 'Farbe ändern', size = 32 }: { value: string; onChange: (c: string) => void; title?: string; size?: number }) {
  const { doc } = useApp()
  const nativeRef = useRef<HTMLInputElement>(null)
  const used = [...new Set(liveCategories(doc).map((c) => c.color.toLowerCase()))]
  const Swatch = ({ c, label }: { c: string; label?: string }) => (
    <button
      title={label ?? c}
      className={cn('size-7 rounded-full transition hover:scale-110', isNearWhite(c) && 'ring-1 ring-black/15 dark:ring-white/10', c.toLowerCase() === value.toLowerCase() && 'ring-2 ring-foreground ring-offset-2')}
      style={{ background: c }}
      onClick={() => onChange(c)}
    />
  )
  return (
    <Popover>
      <PopoverTrigger
        className={cn('shrink-0 rounded-full transition hover:scale-105', isNearWhite(value) && 'ring-1 ring-black/15 dark:ring-white/10')}
        style={{ background: value, width: size, height: size }}
        title={title}
      />
      <PopoverContent className="w-72 p-3" align="start">
        <Button variant="secondary" size="sm" className="w-full justify-start" onClick={() => nativeRef.current?.click()}>
          <Pipette /> Eigene Farbe wählen…
        </Button>
        <input ref={nativeRef} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="sr-only" />
        {used.length > 0 && (
          <>
            <p className="mt-3 mb-1.5 text-xs font-medium text-muted-foreground">Bereits verwendet</p>
            <div className="flex flex-wrap gap-1.5">{used.map((c) => <Swatch key={c} c={c} />)}</div>
          </>
        )}
        <p className="mt-3 mb-1.5 text-xs font-medium text-muted-foreground">Vorschläge</p>
        <div className="grid grid-cols-6 gap-1.5">
          {COLOR_PAIRS.map((p) => (
            <Swatch key={p.vivid} c={p.vivid} label={p.name} />
          ))}
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-block size-3 rounded-full" style={{ background: mutedOf(value) }} /> Gedämpfte Variante (automatisch)
        </p>
      </PopoverContent>
    </Popover>
  )
}

/** Manage the address book's categories: rename, recolour, choose what they connect, delete. */
export function CategoriesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  useDocVersion(doc, { enabled: open })
  // most used first, then alphabetical; frozen while the dialog is open so rows don't jump while typing
  const order = useMemo(
    () =>
      liveCategories(doc)
        .map((c) => ({ id: c.id, used: categoryUsage(doc, c.id), label: c.label }))
        .sort((a, b) => b.used - a.used || a.label.localeCompare(b.label, 'de'))
        .map((c) => c.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open],
  )
  const cats = liveCategories(doc).sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id)
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib)
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Kategorien</DialogTitle>
          <DialogDescription>Gelten für das ganze Adressbuch. Einseitig formulieren: „A kennt B“, „A arbeitet bei B“.</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 grid max-h-[60vh] gap-2 overflow-y-auto p-1">
          {cats.map((c) => {
            const t = getThing(doc, c.id)!
            const used = categoryUsage(doc, c.id)
            return (
              <div key={c.id} className="flex items-center gap-2">
                <ColorSwatch
                  value={c.color}
                  onChange={(v) => {
                    setVal(doc, user, t, 'color', v)
                    if (val(t, 'colorProminent')) setVal(doc, user, t, 'colorProminent', v)
                  }}
                />
                <Input value={c.label} onChange={(e) => setVal(doc, user, t, 'label', e.target.value)} />
                <select
                  className="h-8 shrink-0 rounded-md border bg-background pr-7 pl-2 text-xs"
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
        <Button onClick={() => setCreating(true)}>
          <Plus /> Neue Kategorie
        </Button>
        <NewCategoryDialog open={creating} onOpenChange={setCreating} onCreate={(l, col) => createCategory(doc, user, l, col)} />
      </DialogContent>
    </Dialog>
  )
}
