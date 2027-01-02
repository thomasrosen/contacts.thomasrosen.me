import { lazy, Suspense, useState } from 'react'
import { Building, Mail, MapPin, Pencil, Phone, Plus, ReceiptLong, X } from '@/components/icons'
import { useApp } from '@/context'
import { money, tr } from '@/i18n'
import { addressText, textParts } from '@/model/address'
import { missing } from '@/model/booking'
import { houseOf } from '@/model/places'
import type { Media } from '@/model/media'
import { mayPatch } from '@/model/mediaStore'
import { Group } from '../Grouped'
import { ListRow, RowLine, RowText } from '../ListRow'
import { thingSub, thingTitle, ThingIcon } from '../photo/things'
import { dropBooking } from './change'
import { useBookings } from './useBookings'
import { countOf, whenPaid } from './words'

const BookingEditor = lazy(() => import('./BookingEditor'))

const SHOWN = 6

/** What was spent, as this photo or file proves it: how much, when, where, by whom, and what was bought. */
export function BookingGroup({ m }: { m: Media }) {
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
  const parts = b.address ? textParts(b.address) : undefined, left = missing(b), items = b.items ?? [], shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN)
  const icon = 'flex size-8 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4.5'
  return (
    <Group title={tr('money.booking')} help="money">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className={icon}><ReceiptLong /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-semibold tabular-nums">{money(b.amount, b.currency)}</span>
          {b.date && <RowLine>{whenPaid(b.date, true)}</RowLine>}
        </span>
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
      {b.address && (
        <ListRow disabled={!parts || !houseOf(parts)} onClick={() => parts && select({ kind: 'adr', facet: 'streetAddress', parts })}>
          <span className={icon}><MapPin /></span>
          <RowText title={parts ? addressText('', parts) : b.address} wrap />
        </ListRow>
      )}
      {b.tel && (
        <a className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50" href={`tel:${b.tel.replace(/[^\d+]/g, '')}`}>
          <span className={icon}><Phone /></span>
          <RowText title={b.tel} />
        </a>
      )}
      {b.email && (
        <a className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50" href={`mailto:${b.email}`}>
          <span className={icon}><Mail /></span>
          <RowText title={b.email} />
        </a>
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
      {b.taxNo && <p className="px-3 py-2 text-xs text-muted-foreground">{tr('money.tax-no')}: {b.taxNo}</p>}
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
