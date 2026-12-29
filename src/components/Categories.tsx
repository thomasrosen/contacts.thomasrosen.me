import { LabelField } from './LabelField'
import { tr } from '@/i18n'
import { ArrowLeftRight, ArrowRight, Check, ChevronDown, Plus, Settings2, X } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { COLOR_PAIRS } from '@/model/colors'
import { useApp } from '@/context'
import {
  categoryOf,
  categoryTitle,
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
  UNSET_CATEGORY,
  val,
  type CategoryInfo,
  type EndKind,
  type CategoryType,
  type NewCategory,
} from '@/model/ops'
import { cn } from '@/lib/utils'
import { Segmented } from './calendar/segmented'
import { cardClass, FormRow, inputClass, PickMany, PickOne, selectClass } from './FormRows'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

export const Dot = ({ color, className }: { color: string; className?: string }) => (
  <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: color }} />
)

/** Small arrow after the dot: → a directed category, ↔ one that reads the same both ways. */
const DirIcon = ({ directed }: { directed: boolean }) => {
  const Icon = directed ? ArrowRight : ArrowLeftRight
  return (
    <span title={directed ? tr('category.directed') : tr('category.both-ways')} className="-mx-0.5 shrink-0 text-muted-foreground">
      <Icon className="size-3.5" />
    </span>
  )
}

/** What may stand on a side of a connection. */
const KINDS = END_KINDS.map((value) => ({ value, label: value === 'person' ? tr('common.persons') : tr('common.orgs') }))

/** Dropdown to pick a category (with "new" and "manage" entries); only those that fit the two ends. */
export function CategoryPicker({ value, onChange, ends, className }: { value: string; onChange: (id: string) => void; ends: [EndKind, EndKind]; className?: string }) {
  const { doc, user, openCategories } = useApp()
  const [creating, setCreating] = useState(false)
  const cat = categoryOf(doc, value)
  const fitting = fittingCategories(doc, ends[0], ends[1])
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className={cn('justify-between gap-2', value === UNSET_CATEGORY && 'bg-primary text-primary-foreground hover:bg-primary/85 aria-expanded:bg-primary/85 aria-expanded:text-primary-foreground', className)} />}>
          {value === UNSET_CATEGORY ? (
            <span className="truncate">{tr('category.pick-connection')}</span>
          ) : (
            <span className="flex min-w-0 items-center gap-2">
              <Dot color={cat.color} />
              <DirIcon directed={cat.directed} />
              <span className="truncate">{categoryTitle(cat)}</span>
            </span>
          )}
          <ChevronDown className="opacity-50" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          {fitting.map((c) => (
            <MenuItem key={c.id} onClick={() => onChange(c.id)}>
              <Dot color={c.color} />
              <DirIcon directed={c.directed} />
              <span className="min-w-0 flex-1 truncate">{categoryTitle(c)}</span>
              {c.id === value && <Check />}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onClick={() => setCreating(true)}>
            <Plus /> {tr('category.new')}
          </MenuItem>
          <MenuItem onClick={() => openCategories('link')}>
            <Settings2 /> {tr('common.categories-manage')}
          </MenuItem>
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
      <label className="relative size-8 shrink-0 cursor-pointer rounded-full ring-1 ring-black/10 transition hover:scale-105 dark:ring-white/15" style={{ background: value }} title={tr('category.pick-colour')}>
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

/** The reverse of a directed category: another category, picked from the list. */
function ReverseSelect({ self, value, onChange }: { self?: string; value: string; onChange: (id: string) => void }) {
  const { doc } = useApp()
  const cats = liveCategories(doc).filter((c) => c.id !== self)
  const cur = value ? categoryOf(doc, value) : null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={selectClass}>
        {cur && !cur.deleted ? (
          <>
            <Dot color={cur.color} />
            <span className="min-w-0 flex-1 truncate">{categoryTitle(cur)}</span>
          </>
        ) : (
          <span className="flex-1 text-muted-foreground">{tr('common.none')}</span>
        )}
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <MenuItem onClick={() => onChange('')}>
          <span className="flex-1 text-muted-foreground">{tr('common.none')}</span>
          {!cur && <Check />}
        </MenuItem>
        {cats.map((c) => (
          <MenuItem key={c.id} onClick={() => onChange(c.id)}>
            <Dot color={c.color} />
            <span className="min-w-0 flex-1 truncate">{categoryTitle(c)}</span>
            {c.id === value && <Check />}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

type CategoryDraft = { label: string; labelPast: string; color: string; directed: boolean; reverse: string; type: CategoryType | ''; fromKinds: EndKind[]; toKinds: EndKind[] }

/** The types a category may have, going by its direction and sides. */
const typesFor = (v: CategoryDraft) => CATEGORY_TYPES.filter((k) => categoryTypeFits(k, v.directed, v.fromKinds, v.directed ? v.toKinds : v.fromKinds))

/** Everything about a category, as rows: names now and once ended, colour, direction, reverse, sides. */
export function CategoryFields({ self, value: v, onChange }: { self?: string; value: CategoryDraft; onChange: (patch: Partial<CategoryDraft>) => void }) {
  const types = typesFor(v)
  return (
    <div className="divide-y divide-border/70">
      <FormRow label={tr('common.now')} top>
        <LabelField live label={tr('common.now')} value={v.label} onChange={(label) => onChange({ label })} placeholder={tr('category.example-now')} />
      </FormRow>
      <FormRow label={tr('category.past')} top>
        <LabelField live label={tr('category.past')} value={v.labelPast} onChange={(labelPast) => onChange({ labelPast })} placeholder={tr('category.example-past')} />
      </FormRow>
      <FormRow label={tr('category.colour')}>
        <ColorField value={v.color} onChange={(color) => onChange({ color })} />
      </FormRow>
      <FormRow label={tr('category.direction')}>
        <Segmented
          fit
          label={tr('category.direction')}
          value={v.directed ? 'one' : 'both'}
          onChange={(d) => onChange({ directed: d === 'one' })}
          options={[
            {
              value: 'both',
              label: (
                <>
                  <ArrowLeftRight className="size-3.5" /> <span className="truncate">{tr('category.both-ways')}</span>
                </>
              ),
            },
            {
              value: 'one',
              label: (
                <>
                  <ArrowRight className="size-3.5" /> {tr('category.directed')}
                </>
              ),
            },
          ]}
        />
      </FormRow>
      {v.directed ? (
        <>
          <FormRow label={tr('category.reverse')}>
            <ReverseSelect self={self} value={v.reverse} onChange={(reverse) => onChange({ reverse })} />
          </FormRow>
          <FormRow label={tr('common.from')}>
            <PickMany value={v.fromKinds} options={KINDS} empty={tr('category.all')} hint={tr('category.none-means-all')} onChange={(fromKinds) => onChange({ fromKinds })} />
          </FormRow>
          <FormRow label={tr('category.to')}>
            <PickMany value={v.toKinds} options={KINDS} empty={tr('category.all')} hint={tr('category.none-means-all')} onChange={(toKinds) => onChange({ toKinds })} />
          </FormRow>
        </>
      ) : (
        <FormRow label={tr('category.connects')}>
          <PickMany value={v.fromKinds} options={KINDS} empty={tr('category.all')} hint={tr('category.none-means-all')} onChange={(fromKinds) => onChange({ fromKinds })} />
        </FormRow>
      )}
      {types.length > 0 && (
        <FormRow label={tr('category.kind')}>
          <PickOne
            label={tr('category.kind')}
            value={v.type && categoryTypeFits(v.type, v.directed) ? v.type : ''}
            options={types.map((value) => ({ value, label: CATEGORY_TYPE_LABELS[value] }))}
            hint={tr('category.types-about', { x: v.directed && types.includes('parent') ? tr('category.types-about-family') : '', x2: types.includes('part-of') ? tr('category.types-about-part') : '', x3: types.includes('together') ? tr('category.types-about-loose') : '' })}
            onChange={(type) => onChange({ type })}
          />
        </FormRow>
      )}
    </div>
  )
}

export const draftOf = (doc: ReturnType<typeof useApp>['doc'], c: CategoryInfo): CategoryDraft => {
  const t = getThing(doc, c.id)
  return { label: val(t, 'label'), labelPast: val(t, 'labelPast'), color: c.color, directed: c.directed, reverse: c.reverse?.id ?? '', type: c.type ?? '', fromKinds: c.fromKinds, toKinds: c.toKinds }
}

/** Write a change from the fields to a category. */
export function writeCategory(doc: ReturnType<typeof useApp>['doc'], user: string, c: CategoryInfo, patch: Partial<CategoryDraft>) {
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
      label={tr('common.category-new')}
      className="h-auto"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.cancel')} onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('common.category-new')}
          right={
            <RoundButton green title={tr('common.create')} onClick={create} disabled={!draft.label.trim()}>
              <Check className="size-5" bold />
            </RoundButton>
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
          <p className="px-3 pb-2 text-xs text-muted-foreground">{tr('category.phrasing')}</p>
          <div className={cardClass}>
            <CategoryFields value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
          </div>
        </div>
      </div>
    </SheetDialog>
  )
}
