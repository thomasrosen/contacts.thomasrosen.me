import { wordText } from '@/model/words'
import { LabelField } from './LabelField'
import { tr } from '@/i18n'
import { Check, ChevronDown, Plus, Trash, X } from '@/components/icons'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useOrder } from '@/hooks/useOrder'
import { useDocVersion } from '@/hooks/useY'
import { getThing, setVal, softDeleteThing, type AddressType } from '@/model/ops'
import { useLabelCounts } from '@/model/mediaMany'
import { library, useMediaVersion } from '@/model/mediaStore'
import { createAddressLabel, createOrgCategory, deletePersonLabel, LABEL_FOR, labelKey, orgCategories, orgsByCategory, peopleByCategory, personLabels, renameOrgCategory, renamePersonLabel, setLabelFront, setLabelGuide, setLabelUses, setPersonLabel, type CategoryAbout, type LabelFor, type OrgCategory, type PersonLabel } from '@/model/places'
import type { GuideKind } from '@/model/guide'
import { cn } from '@/lib/utils'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Segmented } from './calendar/segmented'
import { EmojiField } from './EmojiField'
import { cardClass, selectClass } from './FormRows'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** What an address with this label says about the person. */
const TYPES: { key: AddressType; label: string; hint: string }[] = [
  { key: 'home', label: tr('placeCategories.home'), hint: tr('placeCategories.home-hint') },
  { key: 'work', label: tr('placeCategories.work'), hint: '' },
  { key: 'origin', label: tr('common.life-story'), hint: tr('placeCategories.life-hint') },
  { key: 'visit', label: tr('placeCategories.visit'), hint: tr('placeCategories.visit-hint') },
  { key: 'wish', label: tr('placeCategories.wish'), hint: tr('placeCategories.wish-hint') },
  { key: '', label: tr('category.none'), hint: '' },
]

/** What a label can be given to. */
const USES: Record<LabelFor, string> = { person: tr('common.persons'), org: tr('placeCategories.orgs-places'), media: tr('placeCategories.media'), file: tr('common.files') }
/** What a text with a label is shown as. */
const GUIDES: { value: GuideKind | ''; label: string }[] = [
  { value: '', label: tr('placeCategories.shows-as-text') },
  { value: 'recipe', label: tr('guide.recipe') },
  { value: 'howto', label: tr('guide.howto') },
]
const usesText = (n: number) => tr('placeCategories.n-uses', { n })
const addressesText = (n: number) => tr('placeCategories.n-addresses', { n })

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
function Row({ emoji, onEmoji, label, onLabel, fresh, usage, onUsage, taken, ask, onDelete, below, children }: { emoji: string; onEmoji: (e: string) => void; label: string; onLabel: (v: string) => void; fresh: boolean; usage: string; onUsage?: () => void; taken: (name: string) => boolean; /** asked before deleting; empty: deleted right away */ ask: string; onDelete: () => void; below?: React.ReactNode; children?: React.ReactNode }) {
  const [asking, setAsking] = useState(false)
  return (
    <div className={cardClass}>
      <div className="flex items-start gap-2 p-2 [&>button]:my-0.5">
        <EmojiField value={emoji} onChange={onEmoji} />
        <LabelField required={!!label} label={tr('common.name')} placeholder={tr('common.name')} autoFocus={fresh} value={label} onChange={onLabel} note={(name) => taken(name) && tr('placeCategories.exists')} />
        {children}
        <Button variant="ghost" size="icon-sm" title={tr('placeCategories.label-delete')} onClick={() => (ask ? setAsking(true) : onDelete())}>
          <Trash />
        </Button>
      </div>
      {below}
      <div className="-mt-1 pr-3 pb-2 pl-13 text-xs text-muted-foreground tabular-nums">
        {onUsage ? (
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

/** What a label can be given to: any number of them, switched on and off with a tap. */
function Uses({ c }: { c: OrgCategory }) {
  const { doc, user } = useApp()
  return (
    <div className="-mt-1 flex flex-wrap gap-1.5 pr-3 pb-2 pl-13" role="group" aria-label={tr('placeCategories.used-for')}>
      {LABEL_FOR.map((u) => {
        const on = c.uses.includes(u)
        return (
          <button key={u} aria-pressed={on} className={cn('h-7 rounded-full px-2.5 text-xs font-medium transition', on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground')} onClick={() => setLabelUses(doc, user, c.id, on ? c.uses.filter((x) => x !== u) : [...c.uses, u])}>
            {USES[u]}
          </button>
        )
      })}
    </div>
  )
}

function LabelRow({ c, media, fresh, onShow }: { c: OrgCategory; /** photos and files that have it */ media: number; fresh: boolean; onShow: () => void }) {
  const { doc, user } = useApp()
  const n = (orgsByCategory(doc).get(c.id)?.length ?? 0) + (peopleByCategory(doc).get(c.id)?.length ?? 0) + media
  const set = (key: string) => (v: string) => setVal(doc, user, getThing(doc, c.id)!, key, v)
  return (
    <Row
      emoji={c.emoji}
      onEmoji={set('emoji')}
      label={c.name}
      onLabel={(name) => renameOrgCategory(doc, user, c.id, name)}
      fresh={fresh}
      usage={usesText(n)}
      onUsage={n ? onShow : undefined}
      taken={(name) => orgCategories(doc).some((x) => x.id !== c.id && labelKey(x.name) === labelKey(name))}
      ask={n ? tr('placeCategories.delete-label', { label: c.label, n: usesText(n) }) : ''}
      onDelete={() => softDeleteThing(doc, user, c.id)}
      below={
        <>
          <Uses c={c} />
          {(c.uses.includes('file') || c.guide) && (
            <div className="-mt-2 pl-10">
              <ChoiceRow label={tr('placeCategories.shows-as')} value={c.guide ?? ''} options={GUIDES} onChange={(kind) => setLabelGuide(doc, user, c.id, kind)} />
            </div>
          )}
          {c.uses.includes('media') && (
            <div className="-mt-2 pl-10">
              <SwitchRow label={tr('placeCategories.front')} checked={c.front} onChange={(on) => setLabelFront(doc, user, c.id, on)} />
            </div>
          )}
        </>
      }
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
      taken={(name) => labelKey(name) !== l.key && personLabels(doc).some((x) => x.key === labelKey(name))}
      ask={n ? tr('placeCategories.delete-address-label', { label: wordText(doc, l.label), n: addressesText(n) }) : ''}
      onDelete={() => deletePersonLabel(doc, user, l)}
    >
      <TypeSelect value={l.type} onChange={(t) => setPersonLabel(doc, user, l, 'addressType', t || 'none')} />
    </Row>
  )
}

const everyFile = () => library().live
/** Settings → "Labels": those for people, organisations, photos and files, and what addresses are to people. */
export function PlaceCategoriesDialog({ open, about, onOpenChange }: { open: boolean; about: CategoryAbout; onOpenChange: (o: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('common.labels')}>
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
  useMediaVersion()
  // '' : all of them
  const [use, setUse] = useState<LabelFor | ''>('')
  const labels = orgCategories(doc).filter((c) => !use || c.id === fresh || c.uses.includes(use)), media = useLabelCounts(doc, everyFile)
  const add = () => {
    const id = tab === 'label' ? createOrgCategory(doc, user, '', '', [use || 'org']) : createAddressLabel(doc, user)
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
        title={tr('common.labels')}
        subtitle={tr('placeCategories.same-for-all')}
        right={
          <RoundButton green title={tr('common.label-add')} onClick={add}>
            <Plus className="size-5" bold />
          </RoundButton>
        }
      />
      <div className="px-3 pb-3">
        <Segmented
          label={tr('placeCategories.which')}
          value={tab}
          options={[
            { value: 'label', label: tr('common.labels') },
            { value: 'address', label: tr('placeCategories.of-persons') },
          ]}
          onChange={setTab}
          className="bg-black/5 dark:bg-white/10"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
        {tab === 'label' ? (
          <>
            <div className="flex flex-wrap gap-1.5 px-1" role="group" aria-label={tr('placeCategories.used-for')}>
              {(['', ...LABEL_FOR] as const).map((u) => (
                <button key={u} aria-pressed={use === u} className={cn('h-8 rounded-full px-3 text-sm font-medium transition', use === u ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground shadow-xs hover:text-foreground')} onClick={() => setUse(u)}>
                  {u ? USES[u] : tr('placeCategories.all')}
                </button>
              ))}
            </div>
            {[...labels].sort((a, b) => Number(b.id === fresh) - Number(a.id === fresh)).map((c) => (
              <LabelRow
                key={c.id}
                c={c}
                media={media.get(c.id) ?? 0}
                fresh={c.id === fresh}
                onShow={() => {
                  onClose()
                  select({ kind: 'orgCategory', id: c.id })
                }}
              />
            ))}
            {!labels.length && <p className="px-3 text-sm text-muted-foreground">{tr('placeCategories.empty')}</p>}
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
