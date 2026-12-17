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
import { categoryOf, categoryUsage, createCategory, END_KINDS, fittingCategories, getThing, liveCategories, setCategoryDirected, setVal, softDeleteThing, val, categoryAlso, type CategoryInfo, type EndKind, type NewCategory } from '@/model/ops'
import { cn } from '@/lib/utils'

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
)

const KIND_NAMES: Record<EndKind, string> = { person: 'Personen', org: 'Organisationen' }

/** Dropdown to pick a category (with "new" and "manage" entries); only those that fit the two ends. */
export function CategoryPicker({ value, onChange, ends, className }: { value: string; onChange: (id: string) => void; ends: [EndKind, EndKind]; className?: string }) {
  const { doc, user, openCategories } = useApp()
  const [creating, setCreating] = useState(false)
  const cat = categoryOf(doc, value)
  const fitting = fittingCategories(doc, ends[0], ends[1])
  const item = (c: CategoryInfo) => {
    const also = categoryAlso(c)
    return (
      <DropdownMenuItem key={c.id} onClick={() => onChange(c.id)} className="items-start">
        <Dot color={c.color} className="mt-1" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{c.label}</span>
          {also && <span className="block truncate text-xs text-muted-foreground">{also}</span>}
        </span>
        {c.id === value && <Check />}
      </DropdownMenuItem>
    )
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className={cn('justify-between gap-2', className)} />}>
          <span className="flex min-w-0 items-center gap-2">
            <Dot color={cat.color} />
            <span className="truncate">{[cat.label, cat.labelPast].filter(Boolean).join(' / ')}</span>
          </span>
          <ChevronDown className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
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
      <NewCategoryDialog
        open={creating}
        onOpenChange={setCreating}
        initial={{ fromKinds: [ends[0]], toKinds: [ends[1]], directed: ends[0] !== ends[1] }}
        onCreate={(c) => onChange(createCategory(doc, user, c))}
      />
    </>
  )
}

const fieldClass = 'h-8 text-sm'

/** Toggle buttons for what may stand on one side; at least one stays on. */
function KindToggles({ value, onChange }: { value: EndKind[]; onChange: (v: EndKind[]) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5">
      {END_KINDS.map((k) => {
        const on = value.includes(k)
        return (
          <button
            key={k}
            type="button"
            className={cn('rounded-md px-2.5 py-1 text-xs text-muted-foreground', on && 'bg-background text-foreground shadow-xs')}
            onClick={() => {
              const next = on ? value.filter((x) => x !== k) : [...value, k]
              if (next.length) onChange(END_KINDS.filter((x) => next.includes(x)))
            }}
          >
            {KIND_NAMES[k]}
          </button>
        )
      })}
    </div>
  )
}

type CategoryDraft = Required<Omit<NewCategory, 'color'>>

/**
 * Everything about a category except name colour: its names (while it lasts, once it ended,
 * read from the other end), whether it is directed, and what may stand on which side.
 */
function CategoryFields({ value: v, onChange }: { value: CategoryDraft; onChange: (patch: Partial<CategoryDraft>) => void }) {
  const caption = 'w-28 shrink-0 text-xs text-muted-foreground'
  return (
    <div className="grid gap-2">
      <label className="flex items-center gap-2">
        <span className={caption}>Vorbei</span>
        <Input className={fieldClass} value={v.labelPast} onChange={(e) => onChange({ labelPast: e.target.value })} placeholder="optional, z. B. „hat gedatet“, „ist Ex von“" />
      </label>
      <div className="flex items-center gap-2">
        <span className={caption}>Richtung</span>
        <div className="inline-flex rounded-lg bg-muted p-0.5">
          {[
            { d: false, label: 'gilt für beide gleich' },
            { d: true, label: 'gerichtet' },
          ].map((o) => (
            <button
              key={String(o.d)}
              type="button"
              className={cn('rounded-md px-2.5 py-1 text-xs text-muted-foreground', v.directed === o.d && 'bg-background text-foreground shadow-xs')}
              onClick={() => onChange({ directed: o.d })}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {v.directed && (
        <>
          <label className="flex items-center gap-2">
            <span className={caption}>Umgekehrt</span>
            <Input className={fieldClass} value={v.labelReverse} onChange={(e) => onChange({ labelReverse: e.target.value })} placeholder="optional, z. B. „ist Kind von“" />
          </label>
          {(v.labelPast || v.labelReversePast) && (
            <label className="flex items-center gap-2">
              <span className={caption}>Umgekehrt, vorbei</span>
              <Input className={fieldClass} value={v.labelReversePast} onChange={(e) => onChange({ labelReversePast: e.target.value })} placeholder="optional" />
            </label>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className={caption}>{v.directed ? 'Von' : 'Verbindet'}</span>
        <KindToggles value={v.fromKinds} onChange={(fromKinds) => onChange({ fromKinds })} />
      </div>
      {v.directed && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={caption}>Zu</span>
          <KindToggles value={v.toKinds} onChange={(toKinds) => onChange({ toKinds })} />
        </div>
      )}
    </div>
  )
}

const emptyDraft = (init: Partial<CategoryDraft> = {}): CategoryDraft => ({
  label: '',
  labelPast: '',
  labelReverse: '',
  labelReversePast: '',
  directed: false,
  fromKinds: ['person'],
  toKinds: ['person'],
  ...init,
})

export function NewCategoryDialog({
  open,
  onOpenChange,
  onCreate,
  initial,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onCreate: (c: NewCategory) => void
  initial?: Partial<CategoryDraft>
}) {
  const [draft, setDraft] = useState(() => emptyDraft(initial))
  const [color, setColor] = useState(COLOR_PAIRS[6].vivid)
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setDraft(emptyDraft(initial))
        onOpenChange(o)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Neue Kategorie</DialogTitle>
          <DialogDescription>So formulieren, dass „A … B“ einen Satz ergibt, z. B. „datet“, „ist Elternteil von“, „arbeitet bei“.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.label.trim()) return
            onCreate({ ...draft, label: draft.label.trim(), color, toKinds: draft.directed ? draft.toKinds : draft.fromKinds })
            onOpenChange(false)
          }}
        >
          <div className="flex items-center gap-2">
            <ColorSwatch value={color} onChange={setColor} />
            <Input autoFocus value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="jetzt, z. B. „ist zusammen mit“" />
          </div>
          <CategoryFields value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
          <Button type="submit" disabled={!draft.label.trim()}>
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

const kindsText = (c: CategoryInfo) => {
  const names = (ks: EndKind[]) => ks.map((k) => KIND_NAMES[k]).join(' und ')
  return c.directed ? `${names(c.fromKinds)} → ${names(c.toKinds)}` : names(c.fromKinds)
}

/** Manage the address book's categories: rename, recolour, names, direction, what they connect, delete. */
export function CategoriesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [creating, setCreating] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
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
          <DialogDescription>Gelten für das ganze Adressbuch. So formulieren, dass „A … B“ einen Satz ergibt: „A kennt B“, „A ist Elternteil von B“.</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 grid max-h-[60vh] gap-2 overflow-y-auto p-1">
          {cats.map((c) => {
            const t = getThing(doc, c.id)!
            const used = categoryUsage(doc, c.id)
            const open = expanded === c.id
            return (
              <div key={c.id} className="rounded-xl ring-1 ring-black/5 dark:ring-white/10">
                <div className="flex items-center gap-2 p-1.5">
                  <ColorSwatch
                    value={c.color}
                    onChange={(v) => {
                      setVal(doc, user, t, 'color', v)
                      if (val(t, 'colorProminent')) setVal(doc, user, t, 'colorProminent', v)
                    }}
                  />
                  <Input className={fieldClass} value={val(t, 'label')} onChange={(e) => setVal(doc, user, t, 'label', e.target.value)} />
                  <span className="w-6 text-right text-xs text-muted-foreground tabular-nums" title="Verwendungen">
                    {used}
                  </span>
                  <Button variant="ghost" size="icon-sm" title={open ? 'Zuklappen' : 'Richtung, Vergangenheit …'} onClick={() => setExpanded(open ? null : c.id)}>
                    <ChevronDown className={cn('transition', open && 'rotate-180')} />
                  </Button>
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
                {!open ? (
                  <button className="block w-full px-3 pb-2 text-left text-xs text-muted-foreground" onClick={() => setExpanded(c.id)}>
                    {[c.directed ? (c.labelReverse ? `gerichtet, umgekehrt „${c.labelReverse}“` : 'gerichtet') : 'gilt für beide gleich', c.labelPast && `vorbei „${c.labelPast}“`, kindsText(c)].filter(Boolean).join(' · ')}
                  </button>
                ) : (
                  <div className="px-3 pt-1 pb-3">
                    <CategoryFields
                      value={{
                        label: c.label,
                        labelPast: val(t, 'labelPast'),
                        labelReverse: val(t, 'labelReverse'),
                        labelReversePast: val(t, 'labelReversePast'),
                        directed: c.directed,
                        fromKinds: c.fromKinds,
                        toKinds: c.toKinds,
                      }}
                      onChange={(patch) => {
                        doc.transact(() => {
                          for (const key of ['labelPast', 'labelReverse', 'labelReversePast'] as const) if (patch[key] !== undefined) setVal(doc, user, t, key, patch[key]!)
                          if (patch.fromKinds) {
                            setVal(doc, user, t, 'fromKinds', patch.fromKinds.join(','))
                            if (!c.directed) setVal(doc, user, t, 'toKinds', patch.fromKinds.join(','))
                          }
                          if (patch.toKinds) setVal(doc, user, t, 'toKinds', patch.toKinds.join(','))
                          if (patch.directed !== undefined) {
                            // the kinds are written too, so the old "target" no longer decides
                            setVal(doc, user, t, 'fromKinds', c.fromKinds.join(','))
                            setVal(doc, user, t, 'toKinds', (patch.directed ? c.toKinds : c.fromKinds).join(','))
                            setCategoryDirected(doc, user, c.id, patch.directed)
                          }
                        })
                      }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus /> Neue Kategorie
        </Button>
        <NewCategoryDialog open={creating} onOpenChange={setCreating} onCreate={(c) => createCategory(doc, user, c)} />
      </DialogContent>
    </Dialog>
  )
}
