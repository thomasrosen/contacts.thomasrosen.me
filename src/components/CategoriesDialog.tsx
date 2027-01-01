import { ThingAreas } from '@/components/AreaPicker'
import { useState, type ReactNode } from 'react'
import { ChevronDown, Plus, Tags, Trash, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { COLOR_PAIRS } from '@/model/colors'
import type { GuideKind } from '@/model/guide'
import { readMark, setMark } from '@/model/mark'
import { useLabelCounts } from '@/model/mediaMany'
import { library, useMediaVersion } from '@/model/mediaStore'
import { CATEGORY_TYPE_LABELS, categoryTitle, categoryUsage, collator, createCategory, getThing, liveCategories, softDeleteThing, type AddressType, type CategoryInfo } from '@/model/ops'
import { CATEGORY_FOR, createAddressLabel, createOrgCategory, deletePersonLabel, LABEL_FOR, labelKey, orgCategories, orgsByCategory, peopleByCategory, personLabels, placesByCategory, tasksByCategory, renameOrgCategory, renamePersonLabel, setLabelFront, setLabelGuide, setLabelUses, setPersonLabel, setPersonLabelType, type CategoryFor, type OrgCategory, type PersonLabel } from '@/model/places'
import { wordText } from '@/model/words'
import { CategoryFields, draftOf, writeCategory } from './Categories'
import { Empty } from './Empty'
import { cardClass, FormRow, PickMany, PickOne } from './FormRows'
import { LabelField } from './LabelField'
import { LinkMark, Mark } from './Mark'
import { ColorField, SymbolField } from './MarkFields'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/*
 * Settings → "Kategorien": all of them in one list, whatever they are for. Those between people and
 * organisations (Categories.tsx), those on people, organisations, photos and files, and what addresses are to people.
 * Each is a tile that opens to edit it, with the "Art der Kategorie" last: what the app does because of it.
 */

/** What a category can be for. */
const FOR: Record<CategoryFor, string> = { link: tr('common.connections'), person: tr('common.persons'), org: tr('common.orgs'), task: tr('common.tasks'), place: tr('common.places'), media: tr('placeCategories.media'), file: tr('common.files'), address: tr('placeCategories.of-persons') }
/** What a text is shown as because of its category. */
const GUIDES: { value: GuideKind; label: string; hint: string }[] = [
  { value: 'recipe', label: tr('guide.recipe'), hint: tr('placeCategories.recipe-hint') },
  { value: 'howto', label: tr('guide.howto'), hint: tr('placeCategories.howto-hint') },
]
/** What an address with it says about the person. */
const ADDRESSES: { value: AddressType; label: string; hint?: string }[] = [
  { value: 'home', label: tr('placeCategories.home'), hint: tr('placeCategories.home-hint') },
  { value: 'work', label: tr('placeCategories.work') },
  { value: 'origin', label: tr('common.life-story'), hint: tr('placeCategories.life-hint') },
  { value: 'visit', label: tr('placeCategories.visit'), hint: tr('placeCategories.visit-hint') },
  { value: 'wish', label: tr('placeCategories.wish'), hint: tr('placeCategories.wish-hint') },
]
/** Only the app itself gives this one (live.ts): it can not be chosen, changed or deleted. */
const LIVE = { value: 'live', label: tr('common.live-location') }
const nameOf = (options: { value: string; label: string }[], value?: string) => options.find((o) => o.value === value)?.label
const usesText = (n: number) => tr('placeCategories.n-uses', { n })

/** One category: a header line, opened one at a time to edit. `ask`: asked before deleting; empty: deleted right away. */
function CategoryTile({ id, mark, title, summary, usage, ask, open, onToggle, onDelete, children }: { /** its thing, where it has one: that lies in areas */ id?: string; mark: ReactNode; title: string; summary: string; usage: string; ask: string; open: boolean; onToggle: () => void; /** none: it has to stay */ onDelete?: () => void; children: ReactNode }) {
  const [asking, setAsking] = useState(false), { doc } = useApp()
  return (
    <div className={cardClass}>
      <div className="flex items-center gap-2 py-1 pr-1.5 pl-3">
        <button className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 text-left" onClick={onToggle} aria-expanded={open}>
          <span className="flex w-5 shrink-0 justify-center text-lg leading-none">{mark}</span>
          <span className="min-w-0 flex-1">
            <span className={cn('line-clamp-2 block text-sm font-medium', !title && 'text-muted-foreground')}>{title || tr('thing.category-unnamed')}</span>
            {!open && <span className="block truncate text-xs text-muted-foreground">{summary}</span>}
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">{usage}</span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition', open && 'rotate-180')} />
        </button>
        {id && <ThingAreas thing={getThing(doc, id)} about={tr('areas.title')} className="mx-0.5" />}
        {onDelete && (
          <Button variant="ghost" size="icon-sm" title={tr('common.category-delete')} onClick={() => (ask ? setAsking(true) : onDelete())}>
            <Trash />
          </Button>
        )}
      </div>
      {asking && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-red-500/5 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">{ask}</span>
          <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
            {tr('common.cancel')}
          </Button>
          <Button size="sm" variant="destructive" onClick={onDelete}>
            {tr('common.delete')}
          </Button>
        </div>
      )}
      {open && <div className="divide-y divide-border/70 border-t border-border/70">{children}</div>}
    </div>
  )
}
type TileProps = { open: boolean; onToggle: () => void }
const join = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ')

/** Between people and organisations. */
function LinkTile({ c, used, ...tile }: TileProps & { c: CategoryInfo; used: number }) {
  const { doc, user } = useApp()
  const usage = tr('common.n-connections-count', { n: used })
  return (
    <CategoryTile
      {...tile}
      id={c.id}
      mark={<LinkMark c={c} className={c.icon ? 'text-lg' : 'size-3'} />}
      title={categoryTitle(c)}
      summary={join(c.directed ? (c.reverse ? tr('category.directed-reverse', { label: c.reverse.label }) : tr('category.directed')) : tr('category.both-ways'), c.type && CATEGORY_TYPE_LABELS[c.type])}
      usage={usage}
      ask={used ? tr('category.delete-confirm-used', { label: c.label, used: usage, n: used }) : tr('category.delete-confirm', { label: c.label })}
      onDelete={() => softDeleteThing(doc, user, c.id)}
    >
      <p className="px-3 py-2 text-xs text-muted-foreground">{tr('category.phrasing-all')}</p>
      <CategoryFields self={c.id} value={draftOf(doc, c)} onChange={(patch) => writeCategory(doc, user, c, patch)} />
    </CategoryTile>
  )
}

/** Name, symbol and colour, the same for everything that is no connection. */
function NameRows({ name, onName, mark, onMark, fresh, taken }: { name: string; onName: (v: string) => void; mark: string; onMark: (to: { icon?: string; color?: string }) => void; fresh: boolean; taken: (name: string) => boolean }) {
  return (
    <>
      <FormRow label={tr('common.name')} top>
        <LabelField required={!!name} label={tr('common.name')} placeholder={tr('common.name')} autoFocus={fresh} value={name} onChange={onName} note={(v) => taken(v) && tr('placeCategories.exists')} />
      </FormRow>
      <FormRow label={tr('markFields.symbol')}>
        <SymbolField mark={mark} onChange={(icon) => onMark({ icon })} />
      </FormRow>
      <FormRow label={tr('category.colour')} top>
        <ColorField optional value={readMark(mark).color} onChange={(color) => onMark({ color })} />
      </FormRow>
    </>
  )
}

/** On people, organisations, photos and files. */
function LabelTile({ c, used, fresh, onShow, ...tile }: TileProps & { c: OrgCategory; used: number; fresh: boolean; onShow: () => void }) {
  const { doc, user } = useApp()
  return (
    <CategoryTile
      {...tile}
      id={c.id}
      mark={<Mark mark={c.mark} />}
      title={c.label}
      summary={join(c.uses.map((u) => FOR[u]).join(', '), nameOf(GUIDES, c.guide))}
      usage={usesText(used)}
      ask={used ? tr('placeCategories.delete-label', { label: c.label, n: usesText(used) }) : ''}
      onDelete={() => softDeleteThing(doc, user, c.id)}
    >
      <NameRows name={c.name} onName={(name) => renameOrgCategory(doc, user, c.id, name)} mark={c.mark} onMark={(to) => setMark(doc, user, getThing(doc, c.id)!, to)} fresh={fresh} taken={(name) => orgCategories(doc).some((x) => x.id !== c.id && labelKey(x.name) === labelKey(name))} />
      <FormRow label={tr('placeCategories.used-for')}>
        <PickMany label={tr('placeCategories.used-for')} value={c.uses} options={LABEL_FOR.map((u) => ({ value: u, label: FOR[u] }))} empty={tr('common.none')} onChange={(uses) => setLabelUses(doc, user, c.id, uses)} />
      </FormRow>
      {c.uses.includes('media') && (
        <FormRow label={tr('placeCategories.in-stacks')}>
          <label className="flex min-h-9 flex-1 cursor-pointer items-center gap-3 text-sm">
            <span className="min-w-0 flex-1">{tr('placeCategories.front')}</span>
            <Switch checked={c.front} onCheckedChange={(on) => setLabelFront(doc, user, c.id, on)} className="data-checked:bg-[#34C759] dark:data-checked:bg-[#30D158]" />
          </label>
        </FormRow>
      )}
      {(c.uses.includes('file') || c.guide) && (
        <FormRow label={tr('category.kind')}>
          <PickOne label={tr('category.kind')} value={c.guide ?? ''} options={GUIDES} onChange={(kind) => setLabelGuide(doc, user, c.id, kind)} />
        </FormRow>
      )}
      {used > 0 && (
        <button className="w-full px-3 py-2.5 text-left text-sm text-primary hover:bg-muted/50" onClick={onShow}>
          {tr('orgCategories.show-all', { n: used })}
        </button>
      )}
    </CategoryTile>
  )
}

/** What an address is to a person. */
function AddressTile({ l, fresh, onKey, ...tile }: TileProps & { l: PersonLabel; fresh: boolean; onKey: (key: string) => void }) {
  const { doc, user } = useApp()
  const used = l.uses.length, usage = tr('placeCategories.n-addresses', { n: used }), title = l.label && wordText(doc, l.label)
  return (
    <CategoryTile
      {...tile}
      id={l.id}
      mark={<Mark mark={l.mark} />}
      title={title}
      summary={join(FOR.address, nameOf([...ADDRESSES, LIVE], l.type))}
      usage={usage}
      ask={used ? tr('placeCategories.delete-address-label', { label: title, n: usage }) : ''}
      onDelete={l.type === 'live' ? undefined : () => deletePersonLabel(doc, user, l)}
    >
      <NameRows
        name={l.label}
        onName={(to) => {
          renamePersonLabel(doc, user, l, to)
          if (!l.id) onKey(labelKey(to))
        }}
        mark={l.mark}
        onMark={(to) => setPersonLabel(doc, user, l, (t) => setMark(doc, user, t, to))}
        fresh={fresh}
        taken={(name) => labelKey(name) !== l.key && personLabels(doc).some((x) => x.key === labelKey(name))}
      />
      {l.type !== 'live' && (
        <FormRow label={tr('category.kind')}>
          <PickOne label={tr('category.kind')} value={l.type} options={ADDRESSES} onChange={(t) => setPersonLabelType(doc, user, l, t || 'none')} />
        </FormRow>
      )}
    </CategoryTile>
  )
}

const everyFile = () => library().live
type Entry = { key: string; title: string; used: number; uses: CategoryFor[]; tile: (props: TileProps) => ReactNode }

/** `about`: only those for this, to begin with; `id`: opened right away. */
export function CategoriesDialog({ open, about, id, onOpenChange }: { open: boolean; about?: CategoryFor; id?: string; onOpenChange: (o: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('common.categories')}>
      {open && <Content about={about} id={id} onClose={() => onOpenChange(false)} />}
    </SheetDialog>
  )
}

function Content({ about = 'all', id = '', onClose }: { about?: CategoryFor | 'all'; id?: string; onClose: () => void }) {
  const { doc, user, select } = useApp()
  const [use, setUse] = useState(about), [opened, setOpened] = useState(id), [fresh, setFresh] = useState('')
  useDocVersion(doc)
  useMediaVersion()
  const media = useLabelCounts(doc, everyFile), orgs = orgsByCategory(doc), people = peopleByCategory(doc), places = placesByCategory(doc), tasks = tasksByCategory(doc)
  /** one that is only a word at the addresses is called by that, and may be renamed while it is open */
  const [renamed, setRenamed] = useState<Record<string, string>>({})
  const entries: Entry[] = [
    ...liveCategories(doc).map((c): Entry => {
      const used = categoryUsage(doc, c.id)
      return { key: c.id, title: c.label, used, uses: ['link'], tile: (p) => <LinkTile c={c} used={used} {...p} /> }
    }),
    ...orgCategories(doc).map((c): Entry => {
      const used = (orgs.get(c.id)?.length ?? 0) + (people.get(c.id)?.length ?? 0) + (places.get(c.id)?.length ?? 0) + (tasks.get(c.id)?.length ?? 0) + (media.get(c.id) ?? 0)
      return { key: c.id, title: c.label, used, uses: c.uses, tile: (p) => <LabelTile c={c} used={used} fresh={c.id === fresh} onShow={() => (onClose(), select({ kind: 'orgCategory', id: c.id }))} {...p} /> }
    }),
    ...personLabels(doc).map((l): Entry => {
      const key = l.id ?? renamed[l.key] ?? `address ${l.key}`
      return { key, title: l.label, used: l.uses.length, uses: ['address'], tile: (p) => <AddressTile l={l} fresh={key === fresh} onKey={(to) => setRenamed((r) => ({ ...r, [to]: key }))} {...p} /> }
    }),
  ]
  // most used first, then by name; new ones on top. It stays while one is open, so that nothing jumps while typing
  const live = [...entries].sort((a, b) => b.used - a.used || collator.compare(a.title, b.title)).map((e) => e.key).join('\n')
  const [order, setOrder] = useState(live)
  if (!opened && order !== live) setOrder(live)
  const at = new Map(order.split('\n').map((key, i) => [key, i]))
  const shown = entries.filter((e) => use === 'all' || e.key === opened || e.uses.includes(use)).sort((a, b) => Number(b.key === fresh) - Number(a.key === fresh) || (at.get(a.key) ?? -1) - (at.get(b.key) ?? -1))
  const add = (what: CategoryFor) => {
    const made = what === 'link' ? createCategory(doc, user, { label: tr('common.category-new'), color: COLOR_PAIRS[6].vivid }) : what === 'address' ? createAddressLabel(doc, user) : createOrgCategory(doc, user, '', '', [what])
    setFresh(made)
    setOpened(made)
  }
  const plus = <Plus className="size-5" bold />
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('common.categories')}
        help="labels"
        subtitle={tr('common.whole-address-book')}
        right={
          use === 'all' ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<RoundButton green title={tr('common.category-new')} />}>{plus}</DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <p className="px-2 py-1 text-xs text-muted-foreground">{tr('placeCategories.new-for')}</p>
                {CATEGORY_FOR.map((u) => (
                  <MenuItem key={u} onClick={() => add(u)}>
                    {FOR[u]}
                  </MenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <RoundButton green title={tr('common.category-new')} onClick={() => add(use)}>
              {plus}
            </RoundButton>
          )
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
        <div className="-mx-3 -my-1 flex gap-1.5 overflow-x-auto px-3 py-1 [scrollbar-width:none] sm:flex-wrap [&>*]:shrink-0" role="group" aria-label={tr('placeCategories.used-for')}>
          {(['all', ...CATEGORY_FOR] as const).map((u) => (
            <button key={u} aria-pressed={use === u} className={cn('h-8 rounded-full px-3 text-sm font-medium transition', use === u ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground shadow-xs hover:text-foreground')} onClick={() => (setUse(u), setOpened(''))}>
              {u === 'all' ? tr('placeCategories.all') : FOR[u]}
            </button>
          ))}
        </div>
        {shown.map((e) => (
          <div key={e.key} ref={e.key === id ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
            {e.tile({ open: opened === e.key, onToggle: () => setOpened(opened === e.key ? '' : e.key) })}
          </div>
        ))}
        {!shown.length && <Empty icon={Tags} title={tr('placeCategories.empty')} />}
      </div>
    </div>
  )
}
