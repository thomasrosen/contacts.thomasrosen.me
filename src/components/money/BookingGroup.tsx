import { lazy, Suspense, useState } from 'react'
import { Building, MapPin, Pencil, Plus, ReceiptLong, X } from '@/components/icons'
import { useApp } from '@/context'
import { money, tr } from '@/i18n'
import { bookedOn, missing } from '@/model/booking'
import { houseOf, whereIs } from '@/model/places'
import { addressOf, addressWords } from '@/model/seller'
import type { Media } from '@/model/media'
import { mayPatch, mediaOf } from '@/model/mediaStore'
import { AutoMark } from '../AutoMark'
import { Group } from '../Grouped'
import { ListRow, RowLine, RowText } from '../ListRow'
import { thingSub, thingTitle, ThingIcon } from '../photo/things'
import { dropBooking, keepBooking } from './change'
import { useBookings } from './useBookings'
import { countOf, whenPaid } from './words'

const BookingEditor = lazy(() => import('./BookingEditor'))

const SHOWN = 6

/** What was spent, as this photo or file proves it: how much, when, where, by whom, and what was bought. */
export function BookingGroup({ m: photo }: { m: Media }) {
  // several photos can show one receipt
  const m = bookedOn(photo, mediaOf)
  const { doc, user, clickThing, select } = useApp(), [editing, setEditing] = useState(false), [all, setAll] = useState(false)
  const all_ = useBookings(), b = all_.find((x) => x.m.id === m.id)?.b, may = mayPatch(m) && !m.deletedAt
  const editor = editing && (
    <Suspense>
      <BookingEditor m={m} onClose={() => setEditing(false)} />
    </Suspense>
  )
  if (!b)
    return may ? (
      <Group>
        <ListRow onClick={() => setEditing(true)}>
          <Plus className="size-4" />
          <span className="text-sm">{tr('money.booking-add')}</span>
        </ListRow>
        {editor}
      </Group>
    ) : null
  const at = addressOf(doc, b), parts = at && whereIs(doc, at).parts, where = addressWords(doc, b), left = missing(b), items = b.items ?? [], shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN)
  const icon = 'flex size-8 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4.5'
  return (
    <Group title={tr('money.booking')} help="money">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className={icon}><ReceiptLong /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-semibold tabular-nums">{money(b.amount, b.currency)}</span>
          {b.date && <RowLine>{whenPaid(b.date, true)}</RowLine>}
        </span>
        {b.auto && <AutoMark word={tr('autoMark.booking')} about={tr('autoMark.booking-about')} onRight={may ? () => void keepBooking(m, user, m.props.booking!) : undefined} />}
      </div>
      {b.to ? (
        <ListRow onClick={() => clickThing(b.to!, false)}>
          <ThingIcon id={b.to} size={32} />
          <RowText title={thingTitle(doc, b.to)} sub={b.shop && b.shop !== thingTitle(doc, b.to) ? b.shop : thingSub(doc, b.to)} />
        </ListRow>
      ) : (
        b.shop && (
          <div className="flex items-center gap-3 px-3 py-2">
            <span className={icon}><Building /></span>
            <RowText title={b.shop} />
          </div>
        )
      )}
      {where && parts && (
        <ListRow disabled={!houseOf(parts)} onClick={() => select({ kind: 'adr', facet: 'streetAddress', parts })}>
          <span className={icon}><MapPin /></span>
          <RowText title={where} wrap />
        </ListRow>
      )}
      {b.from?.map((id) => (
        <ListRow key={id} onClick={() => clickThing(id, false)}>
          <ThingIcon id={id} size={32} />
          <RowText title={thingTitle(doc, id)} sub={tr('money.bought-by')} />
        </ListRow>
      ))}
      {shown.map((i, n) => {
        const count = countOf(i, b.currency), name = i.thing ? thingTitle(doc, i.thing) : i.text, sub = [i.thing && i.text !== name ? i.text : '', count].filter(Boolean).join(' · ')
        const inside = (
          <>
            <RowText title={name} sub={sub || undefined} wrap />
            <span className="text-sm tabular-nums">{money(i.amount, b.currency)}</span>
          </>
        )
        return i.thing ? (
          <ListRow key={n} onClick={() => select({ kind: 'topic', id: i.thing! })}>{inside}</ListRow>
        ) : (
          <div key={n} className="flex items-center gap-3 px-3 py-2">{inside}</div>
        )
      })}
      {shown.length < items.length && (
        <ListRow onClick={() => setAll(true)}>
          <span className="text-sm text-primary">{tr('money.all-items', { n: items.length })}</span>
        </ListRow>
      )}
      {left !== 0 && <p className="px-3 py-2 text-xs text-amber-700 dark:text-amber-400">{tr('money.missing', { amount: money(left, b.currency) })}</p>}
      {may && (
        <ListRow onClick={() => setEditing(true)}>
          <Pencil className="size-4" />
          <span className="text-sm">{tr('money.booking-edit')}</span>
        </ListRow>
      )}
      {may && (
        <ListRow onClick={() => dropBooking(m, user)}>
          <X className="size-4" />
          <span className="text-sm">{tr('money.booking-none')}</span>
        </ListRow>
      )}
      {editor}
    </Group>
  )
}
