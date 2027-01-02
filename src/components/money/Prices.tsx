import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from '@/components/icons'
import { useApp } from '@/context'
import { money, tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { prices, rise, type Price } from '@/model/booking'
import { resolveWho } from '@/model/ops'
import { Group } from '../Grouped'
import { ListRow, RowText } from '../ListRow'
import { thingTitle, ThingIcon } from '../photo/things'
import { openProof } from './open'
import { useBookings } from './useBookings'
import { percent, perUnit, shopName, whenPaid } from './words'

/** The day as a number, to place it on a line. */
const dayAt = (date: string) => Date.parse(`${date.slice(0, 10).padEnd(7, '-01').padEnd(10, '-01')}T12:00Z`) || 0

/** What one piece cost each time, as a line over the years; a dot for each purchase. */
export function PriceLine({ price, className }: { price: Price; className?: string }) {
  const { bought, min, max, currency, unit } = price, from = dayAt(bought.at(-1)!.date), to = dayAt(bought[0].date), high = max - min
  if (to <= from) return null
  const at = bought.map((b) => ({ b, x: ((dayAt(b.date) - from) / (to - from)) * 100, y: high ? 100 - ((b.price - min) / high) * 100 : 50 }))
  return (
    <div className={cn('relative h-16 px-1.5 py-2', className)} role="img" aria-label={tr('money.price-line', { min: perUnit(min, currency, unit), max: perUnit(max, currency, unit) })}>
      <div className="relative size-full">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <polyline points={at.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-blue-500 dark:stroke-blue-400" />
        </svg>
        {at.map(({ b, x, y }) => (
          <span key={`${b.m.id}-${b.item.text}-${b.item.amount}`} title={`${whenPaid(b.date)}: ${perUnit(b.price, currency, unit)}`} className="absolute size-2 -translate-1/2 rounded-full bg-blue-500 ring-2 ring-background dark:bg-blue-400" style={{ left: `${x}%`, top: `${y}%` }} />
        ))}
      </div>
    </div>
  )
}

const Number_ = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0 flex-1 px-3 py-2.5">
    <div className="truncate text-base font-semibold tabular-nums">{children}</div>
    <div className="truncate text-xs text-muted-foreground">{label}</div>
  </div>
)
/** The lowest, the average and the highest price. */
function Spread({ price: { min, average, max, currency, unit } }: { price: Price }) {
  return (
    <div className="flex divide-x">
      <Number_ label={tr('money.lowest')}>{money(min, currency)}</Number_>
      <Number_ label={unit ? tr('money.average-per', { unit }) : tr('dashboard.average')}>{money(average, currency)}</Number_>
      <Number_ label={tr('money.highest')}>{money(max, currency)}</Number_>
    </div>
  )
}

const SHOWN = 5
/** Each time it was bought: when, where, for how much; leads to the receipt. */
function Purchases({ price }: { price: Price }) {
  const { doc } = useApp(), [all, setAll] = useState(false), { bought, currency, unit } = price, shown = all ? bought : bought.slice(0, SHOWN)
  return (
    <>
      {shown.map((b) => (
        <ListRow key={`${b.m.id}-${b.item.text}-${b.item.amount}`} onClick={() => openProof(b.m)}>
          <RowText title={whenPaid(b.date)} sub={b.to ? thingTitle(doc, b.to) : shopName(b.shop ?? '')} />
          <span className="text-sm tabular-nums">{perUnit(b.price, currency, unit)}</span>
        </ListRow>
      ))}
      {shown.length < bought.length && (
        <ListRow onClick={() => setAll(true)}>
          <span className="text-sm text-primary">{tr('money.all-purchases', { n: bought.length })}</span>
        </ListRow>
      )}
    </>
  )
}

/** On the page of a thing: what it costs. */
export function PriceGroup({ id }: { id: string }) {
  const { doc } = useApp(), all = useBookings()
  const own = useMemo(() => prices(all, (x) => resolveWho(doc, x)).filter((p) => p.thing === id), [all, doc, id])
  return own.map((price, i) => {
    const more = rise(price)
    return (
      <Group key={price.key} title={tr('money.prices')} help={i ? undefined : 'money'}>
        <Spread price={price} />
        {price.bought.length > 1 && <PriceLine price={price} className="mx-3" />}
        {more !== undefined && <p className="px-3 py-2 text-xs text-muted-foreground">{tr('money.since', { part: percent(more), date: whenPaid(price.bought.at(-1)!.date) })}</p>}
        <Purchases price={price} />
      </Group>
    )
  })
}

/** One thing or printed name with its prices; opens to show when and where. */
export function PriceRow({ price }: { price: Price }) {
  const { doc, select } = useApp(), [open, setOpen] = useState(false), more = rise(price), { min, max, average, currency, unit, bought, thing } = price, Arrow = thing ? ChevronRight : ChevronDown
  return (
    <div>
      <ListRow onClick={() => (thing ? select({ kind: 'topic', id: thing }) : setOpen(!open))} aria-expanded={thing ? undefined : open} data-pick={thing}>
        {thing && <ThingIcon id={thing} size={32} />}
        <RowText title={thing ? thingTitle(doc, thing) : price.text} sub={[tr('money.n-bought', { n: bought.length }), min !== max && `${money(min, currency)} – ${money(max, currency)}`].filter(Boolean).join(' · ')} />
        <span className="text-right">
          <span className="block text-sm font-medium tabular-nums">{min !== max ? tr('money.about', { price: perUnit(average, currency, unit) }) : perUnit(average, currency, unit)}</span>
          {!!more && <span className="block text-xs text-muted-foreground tabular-nums">{percent(more)}</span>}
        </span>
        <Arrow className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </ListRow>
      {open && (
        <div className="divide-y border-t bg-muted/30">
          <Spread price={price} />
          {bought.length > 1 && <PriceLine price={price} className="mx-3" />}
          <Purchases price={price} />
        </div>
      )}
    </div>
  )
}
