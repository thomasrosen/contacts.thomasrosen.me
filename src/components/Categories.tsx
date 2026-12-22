import { ArrowLeftRight, ArrowRight, Check, ChevronDown, Plus, Settings2, Trash2, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { COLOR_PAIRS } from '@/model/colors'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import {
  categoryOf,
  categoryTitle,
  categoryUsage,
  createCategory,
  END_KINDS,
  CATEGORY_TYPES,
  CATEGORY_TYPE_LABELS,
  categoryTypeFits,
  fittingCategories,
  getThing,
  liveCategories,
  setCategoryDirected,
  setCategoryType,
  setCategoryKinds,
  setCategoryReverse,
  setVal,
  softDeleteThing,
  val,
  type CategoryInfo,
  type EndKind,
  type CategoryType,
  type NewCategory,
} from '@/model/ops'
import { cn } from '@/lib/utils'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
)

/** Small arrow after the dot: → a directed category, ↔ one that reads the same both ways. */
const DirIcon = ({ directed }: { directed: boolean }) => {
  const Icon = directed ? ArrowRight : ArrowLeftRight
  return (
    <span title={directed ? 'gerichtet' : 'in beide Richtungen'} className="-mx-0.5 shrink-0 text-muted-foreground">
      <Icon className="size-3.5" />
    </span>
  )
}

const KIND_NAMES: Record<EndKind, string> = { person: 'Personen', org: 'Organisationen' }

/** Dropdown to pick a category (with "new" and "manage" entries); only those that fit the two ends. */
export function CategoryPicker({ value, onChange, ends, className }: { value: string; onChange: (id: string) => void; ends: [EndKind, EndKind]; className?: string }) {
  const { doc, user, openCategories } = useApp()
  const [creating, setCreating] = useState(false)
  const cat = categoryOf(doc, value)
  const fitting = fittingCategories(doc, ends[0], ends[1])
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className={cn('justify-between gap-2', className)} />}>
          <span className="flex min-w-0 items-center gap-2">
            <Dot color={cat.color} />
            <DirIcon directed={cat.directed} />
            <span className="truncate">{categoryTitle(cat)}</span>
          </span>
          <ChevronDown className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          {fitting.map((c) => (
            <DropdownMenuItem key={c.id} onClick={() => onChange(c.id)}>
              <Dot color={c.color} />
              <DirIcon directed={c.directed} />
              <span className="min-w-0 flex-1 truncate">{categoryTitle(c)}</span>
              {c.id === value && <Check />}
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
        initial={{ fromKinds: [ends[0]], toKinds: [ends[1]], directed: ends[0] !== ends[1] }}
        onCreate={(c) => onChange(createCategory(doc, user, c))}
      />
    </>
  )
}

// ---------------------------------------------------------------- the fields of one category

const inputClass = 'h-9 w-full min-w-0 rounded-lg bg-muted px-3 text-sm outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring/40'

/** One labelled line of the category editor. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span className="w-20 shrink-0 text-sm text-muted-foreground sm:w-24">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

/** A text field that writes on every keystroke but keeps what is typed (also while it is empty). */
function TextField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input className={inputClass} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

/**
 * Colour: a round swatch that opens the system's own colour picker (on the Mac its colour panel),
 * and the hex code to type in.
 */
function ColorField({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [text, setText] = useState(value)
  // a new colour from outside (picker, someone else) replaces what is typed
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(value)
  }
  return (
    <>
      <label className="relative size-8 shrink-0 cursor-pointer rounded-full ring-1 ring-black/10 transition hover:scale-105 dark:ring-white/15" style={{ background: value }} title="Farbe wählen">
        <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#94a3b8'} onChange={(e) => onChange(e.target.value)} />
      </label>
      <input
        className={cn(inputClass, 'w-28 flex-none font-mono uppercase')}
        value={text}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.trim()
          setText(v)
          const hex = v.startsWith('#') ? v : `#${v}`
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) onChange(hex.toLowerCase())
        }}
      />
    </>
  )
}

/** Segmented control. */
function Segments<T extends string | boolean>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm whitespace-nowrap text-muted-foreground', value === o.v && 'bg-background text-foreground shadow-xs')}
          onClick={() => onChange(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Which kinds may stand on a side: badges in a dropdown; none chosen = all. */
function KindSelect({ value, onChange }: { value: EndKind[]; onChange: (v: EndKind[]) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-left text-sm">
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {value.length ? (
            value.map((k) => (
              <span key={k} className="rounded-full bg-background px-2 py-0.5 text-xs shadow-xs">
                {KIND_NAMES[k]}
              </span>
            ))
          ) : (
            <span className="px-1 text-muted-foreground">alle</span>
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        {END_KINDS.map((k) => (
          <DropdownMenuCheckboxItem
            key={k}
            checked={value.includes(k)}
            closeOnClick={false}
            onCheckedChange={(on) => onChange(END_KINDS.filter((x) => (x === k ? on : value.includes(x))))}
          >
            {KIND_NAMES[k]}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <p className="px-2 py-1 text-xs text-muted-foreground">Nichts ausgewählt: alle</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The reverse of a directed category: another category, picked from the list. */
function ReverseSelect({ self, value, onChange }: { self?: string; value: string; onChange: (id: string) => void }) {
  const { doc } = useApp()
  const cats = liveCategories(doc).filter((c) => c.id !== self)
  const cur = value ? categoryOf(doc, value) : null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-3 text-left text-sm">
        {cur && !cur.deleted ? (
          <>
            <Dot color={cur.color} />
            <span className="min-w-0 flex-1 truncate">{categoryTitle(cur)}</span>
          </>
        ) : (
          <span className="flex-1 text-muted-foreground">keine</span>
        )}
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuItem onClick={() => onChange('')}>
          <span className="flex-1 text-muted-foreground">keine</span>
          {!cur && <Check />}
        </DropdownMenuItem>
        {cats.map((c) => (
          <DropdownMenuItem key={c.id} onClick={() => onChange(c.id)}>
            <Dot color={c.color} />
            <span className="min-w-0 flex-1 truncate">{categoryTitle(c)}</span>
            {c.id === value && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The type of a category: one of the fixed types, or none. */
function TypeSelect({ directed, kinds, value, onChange }: { directed: boolean; kinds: CategoryType[]; value: CategoryType | ''; onChange: (v: CategoryType | '') => void }) {
  const cur = value && categoryTypeFits(value, directed) ? value : ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-3 text-left text-sm">
        <span className={cn('min-w-0 flex-1 truncate', !cur && 'text-muted-foreground')}>{cur ? CATEGORY_TYPE_LABELS[cur] : 'keine'}</span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuItem onClick={() => onChange('')}>
          <span className="flex-1 text-muted-foreground">keine</span>
          {!cur && <Check />}
        </DropdownMenuItem>
        {kinds.map((k) => (
          <DropdownMenuItem key={k} onClick={() => onChange(k)}>
            <span className="flex-1">{CATEGORY_TYPE_LABELS[k]}</span>
            {k === cur && <Check />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <p className="px-2 py-1 text-xs text-muted-foreground">Feste Arten, nach denen sich die App richtet, z. B. im Stammbaum und bei Unterorganisationen.{directed && kinds.includes('parent') ? ' Elternteil: Start ist Elternteil vom Ziel. Kind: Start ist Kind vom Ziel.' : ''}{kinds.includes('part-of') ? ' Teil von: Start gehört zum Ziel. Dachorganisation: Ziel gehört zum Start.' : ''}{kinds.includes('together') ? ' Gehört zusammen: haben miteinander zu tun, keine steht über der anderen.' : ''}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type CategoryDraft = { label: string; labelPast: string; color: string; directed: boolean; reverse: string; type: CategoryType | ''; fromKinds: EndKind[]; toKinds: EndKind[] }

/** The types a category may have, going by its direction and sides. */
const typesFor = (v: CategoryDraft) => CATEGORY_TYPES.filter((k) => categoryTypeFits(k, v.directed, v.fromKinds, v.directed ? v.toKinds : v.fromKinds))

/** Everything about a category, as rows: names now and once ended, colour, direction, reverse, sides. */
function CategoryFields({ self, value: v, onChange }: { self?: string; value: CategoryDraft; onChange: (patch: Partial<CategoryDraft>) => void }) {
  return (
    <div className="divide-y divide-border/70">
      <Row label="Jetzt">
        <TextField value={v.label} onChange={(label) => onChange({ label })} placeholder="z. B. „ist zusammen mit“" />
      </Row>
      <Row label="Vorbei">
        <TextField value={v.labelPast} onChange={(labelPast) => onChange({ labelPast })} placeholder="optional, z. B. „ist Ex von“" />
      </Row>
      <Row label="Farbe">
        <ColorField value={v.color} onChange={(color) => onChange({ color })} />
      </Row>
      <Row label="Richtung">
        <Segments
          value={v.directed}
          onChange={(directed) => onChange({ directed })}
          options={[
            {
              v: false,
              label: (
                <>
                  <ArrowLeftRight className="size-3.5" /> in beide Richtungen
                </>
              ),
            },
            {
              v: true,
              label: (
                <>
                  <ArrowRight className="size-3.5" /> gerichtet
                </>
              ),
            },
          ]}
        />
      </Row>
      {v.directed ? (
        <>
          <Row label="Umgekehrt">
            <ReverseSelect self={self} value={v.reverse} onChange={(reverse) => onChange({ reverse })} />
          </Row>
          <Row label="Von">
            <KindSelect value={v.fromKinds} onChange={(fromKinds) => onChange({ fromKinds })} />
          </Row>
          <Row label="Zu">
            <KindSelect value={v.toKinds} onChange={(toKinds) => onChange({ toKinds })} />
          </Row>
        </>
      ) : (
        <Row label="Verbindet">
          <KindSelect value={v.fromKinds} onChange={(fromKinds) => onChange({ fromKinds })} />
        </Row>
      )}
      {typesFor(v).length > 0 && (
        <Row label="Art der Kategorie">
          <TypeSelect directed={v.directed} kinds={typesFor(v)} value={v.type} onChange={(type) => onChange({ type })} />
        </Row>
      )}
    </div>
  )
}

const draftOf = (doc: ReturnType<typeof useApp>['doc'], c: CategoryInfo): CategoryDraft => {
  const t = getThing(doc, c.id)
  return { label: val(t, 'label'), labelPast: val(t, 'labelPast'), color: c.color, directed: c.directed, reverse: c.reverse?.id ?? '', type: c.type ?? '', fromKinds: c.fromKinds, toKinds: c.toKinds }
}

/** Write a change from the fields to a category. */
function writeCategory(doc: ReturnType<typeof useApp>['doc'], user: string, c: CategoryInfo, patch: Partial<CategoryDraft>) {
  const t = getThing(doc, c.id)
  if (!t) return
  doc.transact(() => {
    if (patch.label !== undefined) setVal(doc, user, t, 'label', patch.label)
    if (patch.labelPast !== undefined) setVal(doc, user, t, 'labelPast', patch.labelPast)
    if (patch.color !== undefined) {
      setVal(doc, user, t, 'color', patch.color)
      if (val(t, 'colorProminent')) setVal(doc, user, t, 'colorProminent', patch.color)
    }
    if (patch.directed !== undefined) setCategoryDirected(doc, user, c.id, patch.directed)
    if (patch.reverse !== undefined) setCategoryReverse(doc, user, c.id, patch.reverse)
    if (patch.type !== undefined) setCategoryType(doc, user, c.id, patch.type)
    if (patch.fromKinds || patch.toKinds) {
      const from = patch.fromKinds ?? c.fromKinds
      setCategoryKinds(doc, user, c.id, from, c.directed ? (patch.toKinds ?? c.toKinds) : from)
    }
  })
}

const emptyDraft = (init: Partial<CategoryDraft> = {}): CategoryDraft => ({ label: '', labelPast: '', color: COLOR_PAIRS[6].vivid, directed: false, reverse: '', type: '', fromKinds: [], toKinds: [], ...init })

/** "Neue Kategorie" from a connection's category picker. */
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
  const create = () => {
    if (!draft.label.trim()) return
    onCreate({ ...draft, label: draft.label.trim(), type: draft.type || undefined })
    onOpenChange(false)
  }
  return (
    <SheetDialog
      open={open}
      onOpenChange={(o) => {
        if (o) setDraft(emptyDraft(initial))
        onOpenChange(o)
      }}
      label="Neue Kategorie"
      className="h-auto"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Abbrechen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Neue Kategorie"
          right={
            <RoundButton green title="Anlegen" onClick={create} disabled={!draft.label.trim()}>
              <Check className="size-5" strokeWidth={3} />
            </RoundButton>
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
          <p className="px-3 pb-2 text-xs text-muted-foreground">So formulieren, dass „A … B“ einen Satz ergibt, z. B. „datet“, „ist Elternteil von“, „arbeitet bei“.</p>
          <div className="overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10">
            <CategoryFields value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
          </div>
        </div>
      </div>
    </SheetDialog>
  )
}

const usageText = (n: number) => `${n} ${n === 1 ? 'Verbindung' : 'Verbindungen'}`

/** One category in the manage dialog: a header line, opened one at a time to edit. */
function CategoryTile({ c, open, onToggle }: { c: CategoryInfo; open: boolean; onToggle: () => void }) {
  const { doc, user } = useApp()
  const used = categoryUsage(doc, c.id)
  const [deleting, setDeleting] = useState(false)
  const summary = [c.directed ? (c.reverse ? `gerichtet, umgekehrt „${c.reverse.label}“` : 'gerichtet') : 'in beide Richtungen', c.type && CATEGORY_TYPE_LABELS[c.type]].filter(Boolean).join(' · ')
  return (
    <div className="overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10">
      <div className="flex items-center gap-2 py-1 pr-1.5 pl-3">
        <button className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 text-left" onClick={onToggle} aria-expanded={open}>
          <Dot color={c.color} className="size-3" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 block text-sm font-medium">{categoryTitle(c)}</span>
            {!open && <span className="block truncate text-xs text-muted-foreground">{summary}</span>}
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">{usageText(used)}</span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition', open && 'rotate-180')} />
        </button>
        <Button variant="ghost" size="icon-sm" title="Kategorie löschen" onClick={() => setDeleting(true)}>
          <Trash2 />
        </Button>
      </div>
      {deleting && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-red-500/5 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">{used ? `„${c.label}“ löschen? ${usageText(used)} ${used === 1 ? 'wird' : 'werden'} dann ausgeblendet.` : `„${c.label}“ löschen?`}</span>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(false)}>
            Abbrechen
          </Button>
          <Button size="sm" variant="destructive" onClick={() => softDeleteThing(doc, user, c.id)}>
            Löschen
          </Button>
        </div>
      )}
      {open && (
        <div className="border-t border-border/70">
          <CategoryFields self={c.id} value={draftOf(doc, c)} onChange={(patch) => writeCategory(doc, user, c, patch)} />
        </div>
      )}
    </div>
  )
}

/** Manage the address book's categories: names, colour, direction, reverse, what they connect, delete. */
export function CategoriesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const [expanded, setExpanded] = useState<string | null>(null)
  useDocVersion(doc, { enabled: open })
  // most used first, then alphabetical; frozen while the dialog is open so tiles don't jump while typing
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
    return (ia < 0 ? -1 : ia) - (ib < 0 ? -1 : ib)
  })
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label="Kategorien">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Kategorien"
          subtitle="für das ganze Adressbuch"
          right={
            <RoundButton
              green
              title="Neue Kategorie"
              onClick={() => setExpanded(createCategory(doc, user, { label: 'Neue Kategorie', color: COLOR_PAIRS[6].vivid }))}
            >
              <Plus className="size-5" strokeWidth={3} />
            </RoundButton>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          <p className="px-3 text-xs text-muted-foreground">So formulieren, dass „A … B“ einen Satz ergibt: „A kennt B“, „A ist Elternteil von B“.</p>
          {cats.map((c) => (
            <CategoryTile key={c.id} c={c} open={expanded === c.id} onToggle={() => setExpanded(expanded === c.id ? null : c.id)} />
          ))}
        </div>
      </div>
    </SheetDialog>
  )
}

