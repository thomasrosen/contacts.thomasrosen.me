import { tr } from '@/i18n'
import { Check, ChevronDown, Plus, Trash, X } from '@/components/icons'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useOrder } from '@/hooks/useOrder'
import { useDocVersion } from '@/hooks/useY'
import { getThing, setVal, softDeleteThing, type AddressType } from '@/model/ops'
import { createAddressLabel, createOrgCategory, deletePersonLabel, labelKey, orgCategories, orgsByCategory, personLabels, renamePersonLabel, setPersonLabel, type CategoryAbout, type OrgCategory, type PersonLabel } from '@/model/places'
import { cn } from '@/lib/utils'
import { Segmented } from './calendar/segmented'
import { EmojiField } from './EmojiField'
import { cardClass, inputClass, selectClass } from './FormRows'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** What an address with this label says about the person. */
const TYPES: { key: AddressType; label: string; hint: string }[] = [
  { key: 'home', label: tr('placeCategories.home'), hint: tr('placeCategories.home-hint') },
  { key: 'work', label: tr('placeCategories.work'), hint: '' },
  { key: 'origin', label: tr('placeCategories.life'), hint: tr('placeCategories.life-hint') },
  { key: 'visit', label: tr('placeCategories.visit'), hint: tr('placeCategories.visit-hint') },
  { key: 'wish', label: tr('placeCategories.wish'), hint: tr('placeCategories.wish-hint') },
  { key: '', label: tr('category.none'), hint: '' },
]

const orgsText = (n: number) => (n === 1 ? '1 Organisation' : tr('common.n-orgs', { n }))
const addressesText = (n: number) => (n === 1 ? '1 Adresse' : tr('placeCategories.n-addresses', { n }))

function DeleteAsk({ text, onCancel, onDelete }: { text: string; onCancel: () => void; onDelete: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t bg-red-500/5 px-3 py-2">
      <span className="min-w-0 flex-1 text-sm">{text}</span>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        {tr('common.cancel')}
      </Button>
      <Button size="sm" variant="destructive" onClick={onDelete}>
        {tr('common.delete')}
      </Button>
    </div>
  )
}

/** Emoji, name, how often it is used, delete. The name is saved when the field is left. */
function Row({ emoji, onEmoji, label, onLabel, fresh, usage, onUsage, taken, ask, onDelete, children }: { emoji: string; onEmoji: (e: string) => void; label: string; onLabel: (v: string) => void; fresh: boolean; usage: string; onUsage?: () => void; taken: (name: string) => boolean; /** asked before deleting; empty: deleted right away */ ask: string; onDelete: () => void; children?: React.ReactNode }) {
  const [name, setName] = useState(label)
  const [known, setKnown] = useState(label)
  const [asking, setAsking] = useState(false)
  if (known !== label) {
    setKnown(label)
    setName(label)
  }
  const save = () => {
    if (!name.trim() && label) return setName(label)
    if (name.trim() !== label) onLabel(name.trim())
  }
  return (
    <div className={cardClass}>
      <div className="flex items-center gap-2 p-2">
        <EmojiField value={emoji} onChange={onEmoji} />
        <input className={cn(inputClass, 'flex-1')} aria-label={tr('common.name')} placeholder={tr('common.name')} autoFocus={fresh} value={name} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        {children}
        <Button variant="ghost" size="icon-sm" title={tr('common.category-delete')} onClick={() => (ask ? setAsking(true) : onDelete())}>
          <Trash />
        </Button>
      </div>
      <div className="-mt-1 pr-3 pb-2 pl-13 text-xs text-muted-foreground tabular-nums">
        {taken(name) ? (
          tr('placeCategories.exists')
        ) : onUsage ? (
          <button className="rounded-sm px-1 text-primary hover:underline" onClick={onUsage}>
            {usage}
          </button>
        ) : (
          <span className="px-1">{usage}</span>
        )}
      </div>
      {asking && <DeleteAsk text={ask} onCancel={() => setAsking(false)} onDelete={onDelete} />}
    </div>
  )
}

function OrgCategoryRow({ c, fresh, onShow }: { c: OrgCategory; fresh: boolean; onShow: () => void }) {
  const { doc, user } = useApp()
  const n = orgsByCategory(doc).get(c.id)?.length ?? 0
  const set = (key: string) => (v: string) => setVal(doc, user, getThing(doc, c.id)!, key, v)
  return (
    <Row
      emoji={c.emoji}
      onEmoji={set('emoji')}
      label={c.label}
      onLabel={set('label')}
      fresh={fresh}
      usage={orgsText(n)}
      onUsage={n ? onShow : undefined}
      taken={(name) => !!name.trim() && orgCategories(doc).some((x) => x.id !== c.id && labelKey(x.label) === labelKey(name))}
      ask={n ? tr('placeCategories.delete-org-category', { label: c.label, n: orgsText(n) }) : ''}
      onDelete={() => softDeleteThing(doc, user, c.id)}
    />
  )
}

function TypeSelect({ value, onChange }: { value: AddressType; onChange: (t: AddressType) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(selectClass, 'w-32 flex-none')} aria-label={tr('common.type')}>
        <span className={cn('min-w-0 flex-1 truncate', !value && 'text-muted-foreground')}>{TYPES.find((t) => t.key === value)?.label}</span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" align="end">
        {TYPES.map((t) => (
          <MenuItem key={t.key} onClick={() => onChange(t.key)}>
            <span className="flex-1">
              <span className="block">{t.label}</span>
              {t.hint && <span className="block text-xs text-muted-foreground">{t.hint}</span>}
            </span>
            {t.key === value && <Check />}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PersonLabelRow({ l, fresh, onKey }: { l: PersonLabel; fresh: boolean; onKey: (key: string) => void }) {
  const { doc, user } = useApp()
  const n = l.uses.length
  return (
    <Row
      emoji={l.emoji}
      onEmoji={(e) => setPersonLabel(doc, user, l, 'emoji', e)}
      label={l.label}
      onLabel={(to) => {
        renamePersonLabel(doc, user, l, to)
        onKey(labelKey(to))
      }}
      fresh={fresh}
      usage={addressesText(n)}
      taken={(name) => !!name.trim() && labelKey(name) !== l.key && personLabels(doc).some((x) => x.key === labelKey(name))}
      ask={n ? tr('placeCategories.delete-address-label', { label: l.label, n: addressesText(n) }) : ''}
      onDelete={() => deletePersonLabel(doc, user, l)}
    >
      <TypeSelect value={l.type} onChange={(t) => setPersonLabel(doc, user, l, 'addressType', t || 'none')} />
    </Row>
  )
}

/** Settings → "Ortskategorien verwalten": what organisations are, and what addresses are to people. */
export function PlaceCategoriesDialog({ open, about, onOpenChange }: { open: boolean; about: CategoryAbout; onOpenChange: (o: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('common.place-categories')}>
      {open && <Content about={about} onClose={() => onOpenChange(false)} />}
    </SheetDialog>
  )
}

function Content({ about, onClose }: { about: CategoryAbout; onClose: () => void }) {
  const { doc, user, select } = useApp()
  const [tab, setTab] = useState(about)
  const [fresh, setFresh] = useState('')
  useDocVersion(doc)
  // new ones on top, everything else stays where it was while it is renamed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [order, setOrder] = useOrder(useMemo(() => personLabels(doc).map((l) => l.key), []))
  const at = (key: string) => order.indexOf(key)
  const orgs = orgCategories(doc)
  const add = () => {
    const id = (tab === 'org' ? createOrgCategory : createAddressLabel)(doc, user)
    setFresh(id)
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('common.place-categories')}
        subtitle={tr('placeCategories.same-for-all')}
        right={
          <RoundButton green title={tr('common.category-add')} onClick={add}>
            <Plus className="size-5" bold />
          </RoundButton>
        }
      />
      <div className="px-3 pb-3">
        <Segmented
          label={tr('placeCategories.which')}
          value={tab}
          options={[
            { value: 'org', label: tr('common.orgs') },
            { value: 'person', label: tr('placeCategories.of-persons') },
          ]}
          onChange={setTab}
          className="bg-black/5 dark:bg-white/10"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
        {tab === 'org' ? (
          <>
            {[...orgs].sort((a, b) => Number(b.id === fresh) - Number(a.id === fresh)).map((c) => (
              <OrgCategoryRow
                key={c.id}
                c={c}
                fresh={c.id === fresh}
                onShow={() => {
                  onClose()
                  select({ kind: 'orgCategory', id: c.id })
                }}
              />
            ))}
            {!orgs.length && <p className="px-3 text-sm text-muted-foreground">{tr('placeCategories.empty')}</p>}
          </>
        ) : (
          [...personLabels(doc)]
            .sort((a, b) => at(a.key) - at(b.key))
            .map((l) => <PersonLabelRow key={l.id ?? l.key} l={l} fresh={l.id === fresh && !!fresh} onKey={(key) => setOrder((o) => o.map((k) => (k === l.key ? key : k)))} />)
        )}
      </div>
    </div>
  )
}
