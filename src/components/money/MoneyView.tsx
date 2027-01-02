import { Suspense, lazy, useMemo, useRef, useState, type ReactNode } from 'react'
import { Payments, Plus } from '@/components/icons'
import { useApp } from '@/context'
import { money, number, tr } from '@/i18n'
import { monthText, MONTH_NAMES, MONTHS_TINY } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { byPerson, byShop, byTime, currencies, prices, sum, type Booked, type Share } from '@/model/booking'
import { mediaPage } from '@/model/facts'
import { hasPicture, type Media } from '@/model/media'
import { filesOf } from '@/model/mediaFilter'
import { resolveWho } from '@/model/ops'
import { cachedPaper } from '@/model/paper'
import { matching } from '@/model/searchMatch'
import { fold } from '@/model/text'
import { useKeptScroll, useUi } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { BarList } from '../Dashboard'
import { DocThumb } from '../doc/DocThumb'
import { Empty } from '../Empty'
import { Group } from '../Grouped'
import { HelpButton } from '../Help'
import { IconButton } from '../IconButton'
import { ListRow, RowText } from '../ListRow'
import { MediaCrop } from '../photo/MediaView'
import { ThingIcon, thingTitle } from '../photo/things'
import { openProof } from './open'
import { PriceRow } from './Prices'
import { useBookings } from './useBookings'
import { shopName, whenPaid } from './words'

const BookingEditor = lazy(() => import('./BookingEditor'))

/** So many bookings or prices are listed before the rest is asked for. */
const SHOWN = 50

/** What was spent, where and by whom, and what things cost. */
export function MoneyView() {
  const { doc, filter } = useApp(), all = useBookings(), part = useUi((u) => u.moneyPart), year = useUi((u) => u.moneyYear), set = useUi.getState().set
  const box = useRef<HTMLDivElement>(null), [adding, setAdding] = useState(false), now = (id: string) => resolveWho(doc, id)
  useKeptScroll(box, 'moneyScroll')
  const found = useMemo(() => {
    const fit = matching(doc, filter.tokens, filter.query, filesOf(all.map((x) => x.m))), typed = fold(filter.query).split(/\s+/).filter(Boolean)
    if (!fit) return all
    // also by what is printed on them: the shop and the items
    const says = ({ b }: Booked) => !filter.tokens.length && typed.every((w) => fold([b.shop, b.address, ...(b.items ?? []).map((i) => i.text)].join(' ')).includes(w))
    return all.filter((x) => fit.has(mediaPage(x.m.id)) || says(x) || [x.b.to, ...(x.b.from ?? []), ...(x.b.items ?? []).map((i) => i.thing)].some((id) => id && fit.has(id)))
  }, [doc, all, filter])
  const [currency, ...others] = useMemo(() => currencies(found), [found]), list = useMemo(() => found.filter((x) => x.b.currency === currency), [found, currency])
  const years = useMemo(() => [...new Set(list.map((x) => x.date.slice(0, 4)))].sort().reverse(), [list])
  const shownYear = year === '' ? '' : year && years.includes(year) ? year : (years[0] ?? '')
  const ofYear = useMemo(() => (shownYear ? list.filter((x) => x.date.startsWith(shownYear)) : list), [list, shownYear])
  const costs = useMemo(() => (part === 'prices' ? prices(found, (id) => resolveWho(doc, id)) : []), [doc, found, part])
  const pad = 'pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pl-[calc(var(--pane-l)+var(--edge-l))]'
  return (
    <div className="absolute inset-0 bg-(--ground)">
      <div ref={box} className={cn('h-full overflow-y-auto overscroll-contain pb-[calc(var(--edge-b)+5rem)] transition-[padding] duration-200', pad)}>
        <div className="mx-auto max-w-2xl">
          <div className="mb-3 flex items-center gap-2 px-4">
            <h1 className="mr-auto text-2xl font-bold tracking-tight">{tr('money.title')}</h1>
            <Segmented fit label={tr('money.title')} value={part} options={[{ value: 'spent', label: tr('money.spent') }, { value: 'prices', label: tr('money.prices') }]} onChange={(moneyPart) => set({ moneyPart })} className="h-10 bg-foreground/[0.06]" />
            <IconButton size="lg" title={tr('money.booking-add')} onClick={() => setAdding(true)}>
              <Plus className="size-5" />
            </IconButton>
            <HelpButton id="money" size="lg" />
          </div>
          {!found.length ? (
            <Empty icon={Payments} className="py-12" title={all.length ? tr('common.nothing-found') : tr('money.empty')} text={all.length ? undefined : tr('money.empty-hint')} />
          ) : part === 'prices' ? (
            <More list={costs} empty={<Empty icon={Payments} className="py-12" title={tr('money.no-prices')} />}>{(p) => <PriceRow key={p.key} price={p} />}</More>
          ) : (
            <Spent list={ofYear} years={years} year={shownYear} currency={currency} others={others.map((c) => money(sum(found.filter((x) => x.b.currency === c && x.date.startsWith(shownYear)).map((x) => x.b.amount)), c))} now={now} />
          )}
        </div>
      </div>
      {adding && (
        <Suspense>
          <BookingEditor onClose={() => setAdding(false)} />
        </Suspense>
      )}
    </div>
  )
}

function Spent({ list, years, year, currency, others, now }: { list: Booked[]; years: string[]; /** '' for all */ year: string; currency: string; /** what was paid in other money */ others: string[]; now: (id: string) => string }) {
  const set = useUi.getState().set, { doc } = useApp(), [picked, setPicked] = useState<{ of: string; key: string } | null>(null)
  const time = useMemo(() => {
    if (!year) return byTime(list, 'year')
    const had = new Map(byTime(list, 'month').map((t) => [t.key, t]))
    return MONTH_NAMES.map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((key) => had.get(key) ?? { key, amount: 0, n: 0 })
  }, [list, year])
  // a month or year that was tapped narrows down everything below
  const chosen = picked?.of === year ? picked.key : '', part = chosen ? list.filter((x) => x.date.startsWith(chosen)) : list
  const total = sum(part.map((x) => x.b.amount)), shops = byShop(part, now), people = byPerson(part, now)
  const named = (key: string) => (key.length > 4 ? monthText(Number(key.slice(0, 4)), Number(key.slice(5, 7))) : key)
  const bars = (shares: Share[]) =>
    shares.map((s) => ({
      key: s.key || '-',
      value: Math.max(0, s.amount),
      display: money(s.amount, currency),
      label: s.id ? <><ThingIcon id={s.id} size={24} /><span className="truncate">{thingTitle(doc, s.id)}</span></> : <span className="truncate">{s.name || tr('common.unknown')}</span>,
      sub: tr('money.n-bookings', { n: s.n }),
    }))
  // from the first to the last month or year with a booking: those between count too, they were cheap
  const had = time.flatMap((t, i) => (t.n ? [i] : [])), span = had.length ? had.at(-1)! - had[0] + 1 : 0
  return (
    <>
      <div className="mb-3 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
        {[...years, ...(years.length > 1 ? [''] : [])].map((y) => (
          <button key={y} type="button" aria-pressed={y === year} className={cn('h-9 shrink-0 rounded-full px-4 text-sm font-medium tabular-nums', y === year ? 'bg-foreground text-background' : 'bg-foreground/[0.06] hover:bg-foreground/10')} onClick={() => set({ moneyYear: y })}>
            {y || tr('common.all')}
          </button>
        ))}
      </div>
      <Group>
        <div className="px-4 py-3.5">
          <div className="text-xs text-muted-foreground">{chosen ? named(chosen) : year || tr('money.all-years')}</div>
          <div className="text-3xl font-semibold tracking-tight tabular-nums">{money(total, currency)}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {[tr('money.n-bookings', { n: part.length }), !chosen && span > 1 && (year ? tr('money.per-month', { amount: money(total / span, currency) }) : tr('money.per-year', { amount: money(total / span, currency) })), others.length > 0 && tr('money.also', { amounts: others.join(', ') })].filter(Boolean).join(' · ')}
          </div>
          <Columns items={time} chosen={chosen} named={named} currency={currency} onPick={(key) => setPicked(key === chosen ? null : { of: year, key })} />
        </div>
      </Group>
      <Group title={tr('common.where')}>
        <div className="p-3.5"><BarList items={bars(shops)} /></div>
      </Group>
      {people.some((p) => p.id) && (
        <Group title={tr('money.bought-by')}>
          <div className="p-3.5"><BarList items={bars(people)} /></div>
        </Group>
      )}
      <More key={`${year}${chosen}`} title={tr('money.bookings')} list={part}>{(x) => <BookingRow key={x.m.id} x={x} />}</More>
    </>
  )
}

/** A column for each month or year; a tap shows only that. */
function Columns({ items, chosen, named, currency, onPick }: { items: { key: string; amount: number; n: number }[]; chosen: string; named: (key: string) => string; currency: string; onPick: (key: string) => void }) {
  const top = Math.max(1, ...items.map((i) => i.amount))
  if (items.length < 2) return null
  return (
    <div className="mt-4">
      <div className="flex h-32 items-end gap-1 border-b border-foreground/15 sm:gap-2">
        {items.map((i) => (
          <button key={i.key} type="button" disabled={!i.n} aria-pressed={i.key === chosen} aria-label={`${named(i.key)}: ${money(i.amount, currency)}`} title={`${named(i.key)}: ${money(i.amount, currency)}`} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end" onClick={() => onPick(i.key)}>
            {i.amount > 0 && <span className="mb-1 text-2xs font-medium tabular-nums max-sm:hidden">{money(i.amount, currency, true)}</span>}
            <span className={cn('w-full max-w-10 rounded-t-[4px] bg-blue-500 transition-opacity group-hover:opacity-80 dark:bg-blue-400', chosen && i.key !== chosen && 'opacity-30')} style={{ height: i.amount > 0 ? `${Math.max(3, (i.amount / top) * 82)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1 text-2xs text-muted-foreground sm:gap-2">
        {items.map((i) => (
          <span key={i.key} className={cn('min-w-0 flex-1 truncate text-center', i.key === chosen && 'font-medium text-foreground')}>{i.key.length > 4 ? MONTHS_TINY[Number(i.key.slice(5, 7)) - 1] : i.key}</span>
        ))}
      </div>
    </div>
  )
}

/** The document on a photo, where there is one: as it was drawn on this device, else that part of the photo. */
function Proof({ m }: { m: Media }) {
  const sheet = cachedPaper(m), corners = m.props.paper?.corners
  if (sheet) return <img src={sheet} alt="" draggable={false} className="size-full object-cover object-top" />
  if (!hasPicture(m)) return <DocThumb m={m} className="size-full" />
  const xs = corners?.map((c) => c[0]) ?? [], ys = corners?.map((c) => c[1]) ?? [], x = Math.min(...xs), y = Math.min(...ys)
  return <MediaCrop m={m} shape={corners && { t: 'rect', x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }} size={36} className="size-full" />
}

function BookingRow({ x: { m, b, date } }: { x: Booked }) {
  const { doc } = useApp()
  const what = (b.items ?? []).slice(0, 4).map((i) => (i.thing ? thingTitle(doc, i.thing) : i.text)).join(', ')
  return (
    <ListRow onClick={() => openProof(m)}>
      <span className="size-9 shrink-0 overflow-hidden rounded-md bg-muted"><Proof m={m} /></span>
      <RowText title={b.to ? thingTitle(doc, b.to) : shopName(b.shop ?? '')} sub={[whenPaid(date), what].filter(Boolean).join(' · ')} />
      <span className="text-sm font-medium tabular-nums">{money(b.amount, b.currency)}</span>
    </ListRow>
  )
}

/** The beginning of a long list, and the rest on a tap. */
function More<T>({ title, list, empty, children }: { title?: string; list: T[]; /** instead of an empty list */ empty?: ReactNode; children: (x: T) => ReactNode }) {
  const [n, setN] = useState(SHOWN)
  if (!list.length) return empty
  return (
    <Group title={title}>
      {list.slice(0, n).map(children)}
      {list.length > n && (
        <ListRow onClick={() => setN(n + SHOWN * 4)}>
          <span className="text-sm text-primary">{tr('common.show-more')}</span>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{number(list.length - n)}</span>
        </ListRow>
      )}
    </Group>
  )
}
