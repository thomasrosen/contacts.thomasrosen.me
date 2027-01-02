import { useState, type ComponentProps } from 'react'
import { Check, Lightbulb, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { money, number, tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { addressText } from '@/model/address'
import { missing, type Booking, type Item } from '@/model/booking'
import { joinWhen, splitWhen } from '@/model/events'
import { areasOfFile, type Media } from '@/model/media'
import { getThing, liveThings, propsOf, propValue, resolveWho } from '@/model/ops'
import { whereIs } from '@/model/places'
import { moveAddress } from '@/model/seller'
import { amountIn } from '@/model/receipt'
import { KIND } from '@/model/schema'
import { CalendarBelow, DateInput, TimeInput } from '../DateInput'
import { FormRow, inputClass, PickOne, selectClass } from '../FormRows'
import { AddRow, appleGreen, Group, RemoveButton } from '../Grouped'
import { PersonPicker } from '../PersonPicker'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { createNamed, ThingIcon, thingTitle } from '../photo/things'
import { keepBooking, newShop } from './change'
import { useBookings } from './useBookings'

/** "1,5", "1.5", "1.234,50" */
function numberIn(text: string): number | undefined {
  const exact = amountIn(text)
  if (exact !== undefined) return exact
  const n = Number(text.replace(/\s/g, '').replace(',', '.'))
  return text.trim() && Number.isFinite(n) ? n : undefined
}

/** A number as it is typed: what is no number yet stays standing there, and is only taken over when it is one. */
function NumberField({ value, digits, onChange, className, ...props }: { value?: number; digits?: number; onChange: (n: number | undefined) => void } & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const words = (n?: number) => (n === undefined ? '' : digits === undefined ? number(n).replace(/[\s\u202f.](?=\d{3})/g, '') : n.toFixed(digits).replace('.', number(1.5).replace(/\d/g, '')))
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <input
      {...props}
      inputMode="decimal"
      autoComplete="off"
      className={cn(inputClass, 'text-right tabular-nums', className)}
      value={typed ?? words(value)}
      onChange={(e) => {
        setTyped(e.target.value)
        const n = numberIn(e.target.value)
        if (n !== undefined || !e.target.value.trim()) onChange(n)
      }}
      onBlur={() => setTyped(null)}
    />
  )
}

const line = (key: number, i: Partial<Item> = {}) => ({ key, text: '', ...i })

/** Enters or corrects what was spent. Without `m` a new one that has no receipt. */
export default function BookingEditor({ m, onClose, onDone }: { m?: Media; onClose: () => void; onDone?: (id: string) => void }) {
  const { doc, user } = useApp(), all = useBookings()
  // as it is shown: also with who and what was found in the address book
  const [before] = useState(() => all.find((x) => x.m.id === m?.id)?.b)
  const [b, setB] = useState<Partial<Booking>>(() => before ?? { currency: all[0]?.b.currency ?? 'EUR', date: m ? undefined : joinWhen(today(), undefined), from: m ? undefined : [resolveWho(doc, user)].filter(Boolean) })
  const [items, setItems] = useState(() => (before?.items ?? []).map((i, n) => line(n, i))), [busy, setBusy] = useState(false)
  const set = (more: Partial<Booking>) => setB((old) => ({ ...old, ...more }))
  const change = (key: number, more: Partial<Item>) => setItems((old) => old.map((i) => (i.key === key ? { ...i, ...more } : i)))
  const currency = b.currency || 'EUR', full = items.flatMap((i) => (i.amount !== undefined && (i.text.trim() || i.thing) ? [{ text: i.text, thing: i.thing, quantity: i.quantity, unit: i.unit, amount: i.amount }] : []))
  const sumOf = full.reduce((n, i) => n + i.amount, 0), amount = b.amount ?? (full.length ? sumOf : undefined)
  const left = amount === undefined ? 0 : missing({ amount, items: full }), { date, time } = splitWhen(b.date ?? '')
  const near = m ? areasOfFile(m) : []
  const save = async () => {
    if (amount === undefined) return
    setBusy(true)
    // what was only found by itself stays that way: it follows the address book
    const plain = m?.props.booking, kept = before && b.to === before.to ? plain?.to : (b.to ?? '')
    const own = full.map((i) => {
      const was = before?.items?.findIndex((x) => x.text === i.text) ?? -1
      return { ...i, thing: was >= 0 && before!.items![was].thing === i.thing ? plain?.items?.[was]?.thing : (i.thing ?? '') }
    })
    // the address on the receipt goes along to another organisation
    const at = b.at ?? (b.to && before?.to && b.to !== before.to ? moveAddress(doc, user, before, b.to, m, all) : undefined)
    const id = await keepBooking(m, user, { ...b, amount, currency, to: m || b.to ? kept : undefined, at, items: own })
    onDone?.(id)
    onClose()
  }
  const branches = b.to ? propsOf(getThing(doc, b.to), 'adr').map(([value, p]) => ({ value, label: addressText(propValue(p), whereIs(doc, p).parts) })) : []
  return (
    <SheetDialog onOpenChange={(o) => !o && onClose()} label={tr('money.booking')} foot className="sm:max-w-xl">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.cancel')} onClick={onClose}>
              <X />
            </RoundButton>
          }
          title={tr('money.booking')}
          help="money"
        />
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          <Group>
            <FormRow label={tr('money.amount')}>
              <NumberField className="min-w-24 flex-1" aria-label={tr('money.amount')} digits={2} value={amount} autoFocus={!before} onChange={(n) => set({ amount: n })} />
              <input className={cn(inputClass, 'w-18 flex-none text-center uppercase')} aria-label={tr('money.currency')} maxLength={3} value={b.currency ?? ''} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
            </FormRow>
            <CalendarBelow>
              <FormRow label={tr('common.date')}>
                <DateInput value={date} onChange={(d) => set({ date: joinWhen(d, time) })} />
                <TimeInput value={time} onChange={(t) => set({ date: joinWhen(date, t) })} />
              </FormRow>
            </CalendarBelow>
            <FormRow label={tr('money.bought-by')} top={!!b.from?.length}>
              {b.from?.map((id) => <Picked key={id} id={id} onRemove={() => set({ from: b.from!.filter((x) => x !== id) })} />)}
              <PersonPicker
                label={tr('common.person-add')}
                kinds={[KIND.person]}
                exclude={b.from ?? []}
                first={() => [...new Set([resolveWho(doc, user), ...all.flatMap((x) => x.b.from ?? [])])]}
                triggerClass={selectClass}
                trigger={<span className="text-muted-foreground">{tr('common.person-add')}</span>}
                onPick={(id) => set({ from: [...(b.from ?? []), id] })}
                onCreate={(name) => set({ from: [...(b.from ?? []), createNamed(doc, user, KIND.person, name, near)] })}
              />
            </FormRow>
          </Group>
          <Group title={tr('common.where')}>
            <FormRow label={tr('common.org')}>
              {b.to ? (
                <Picked id={b.to} onRemove={() => set({ to: undefined, at: undefined })} />
              ) : (
                <PersonPicker
                  label={tr('common.org-add')}
                  kinds={[KIND.org]}
                  exclude={[]}
                  first={() => [...new Set(all.flatMap((x) => x.b.to || []))]}
                  triggerClass={selectClass}
                  trigger={<span className="text-muted-foreground">{tr('common.org-add')}</span>}
                  onPick={(to) => set({ to })}
                  onCreate={(name) => set({ to: newShop(doc, user, name, m) })}
                  action={b.shop ? { label: tr('money.org-create', { name: b.shop }), icon: <Check />, run: () => set({ to: newShop(doc, user, b.shop!, m) }) } : undefined}
                />
              )}
            </FormRow>
            {branches.length > 1 && (
              <FormRow label={tr('common.address')}>
                <PickOne label={tr('common.address')} value={branches.some((x) => x.value === b.at) ? b.at! : ''} options={branches} onChange={(at) => set({ at: at || undefined })} />
              </FormRow>
            )}
            {!b.to && !!before?.shop && (
              <FormRow label={tr('money.printed-name')}>
                <input className={inputClass} aria-label={tr('money.printed-name')} value={b.shop ?? ''} onChange={(e) => set({ shop: e.target.value })} />
              </FormRow>
            )}
          </Group>
          <Group title={tr('money.items')}>
            {items.map((i) => (
              <div key={i.key} className="flex gap-2 px-3 py-2">
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <input className={cn(inputClass, 'flex-1')} aria-label={tr('common.name')} placeholder={tr('common.name')} value={i.text} onChange={(e) => change(i.key, { text: e.target.value })} />
                    <NumberField className="w-22 flex-none" digits={2} aria-label={tr('money.amount')} placeholder={tr('money.amount')} value={i.amount} onChange={(amount) => change(i.key, { amount })} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <NumberField className="w-20 flex-none" aria-label={tr('money.quantity')} placeholder={tr('money.quantity')} value={i.quantity} onChange={(quantity) => change(i.key, { quantity })} />
                    <input className={cn(inputClass, 'w-20 flex-none')} aria-label={tr('money.unit')} placeholder={tr('money.unit')} value={i.unit ?? ''} onChange={(e) => change(i.key, { unit: e.target.value })} />
                    {i.thing ? (
                      <Picked id={i.thing} onRemove={() => change(i.key, { thing: '' })} />
                    ) : (
                      <PersonPicker
                        label={tr('photoThings.add')}
                        kinds={[KIND.topic]}
                        exclude={[]}
                        first={() => liveThings(doc, KIND.topic).flatMap(([id]) => (all.some((x) => x.b.items?.some((o) => o.thing === id)) ? [id] : []))}
                        triggerClass={selectClass}
                        trigger={<><Lightbulb className="size-4 shrink-0 text-muted-foreground" /><span className="truncate text-muted-foreground">{tr('common.thing')}</span></>}
                        onPick={(thing) => change(i.key, { thing })}
                        onCreate={(name) => change(i.key, { thing: createNamed(doc, user, KIND.topic, name, near) })}
                      />
                    )}
                  </div>
                </div>
                <RemoveButton title={tr('money.item-remove')} onClick={() => setItems((old) => old.filter((x) => x !== i))} />
              </div>
            ))}
            <AddRow label={tr('money.item-add')} onClick={() => setItems((old) => [...old, line(Math.max(-1, ...old.map((i) => i.key)) + 1)])} />
            {left !== 0 && <p className="px-3 py-2 text-xs text-amber-700 dark:text-amber-400">{tr('money.missing', { amount: money(left, currency) })}</p>}
          </Group>
        </div>
        <div className="flex h-17 shrink-0 items-center justify-end px-3">
          <Button className={cn('h-10 rounded-full px-5', appleGreen)} disabled={amount === undefined || busy} onClick={() => void save()}>
            <Check bold /> {tr('common.save')}
          </Button>
        </div>
      </div>
    </SheetDialog>
  )
}

const two = (n: number) => String(n).padStart(2, '0')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** Somebody or something that was picked, as a field. */
function Picked({ id, onRemove }: { id: string; onRemove: () => void }) {
  const { doc } = useApp(), name = thingTitle(doc, id)
  return (
    <span className="flex h-9 min-w-36 flex-1 items-center gap-2 rounded-lg bg-muted pl-1.5 text-sm">
      <ThingIcon id={id} size={24} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <button type="button" className="flex size-9 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground" title={tr('common.remove')} aria-label={tr('common.remove-named', { name })} onClick={onRemove}>
        <X className="size-4" />
      </button>
    </span>
  )
}
