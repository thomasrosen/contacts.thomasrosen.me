import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { money, tr } from '@/i18n'
import { currencies, sum, type Booked } from '@/model/booking'
import { hasPicture, type Media } from '@/model/media'
import { cachedPaper } from '@/model/paper'
import { DocThumb } from '../doc/DocThumb'
import { Group } from '../Grouped'
import { ListRow, RowText } from '../ListRow'
import { MediaCrop } from '../photo/MediaView'
import { thingTitle } from '../photo/things'
import { openProof } from './open'
import { useBookings } from './useBookings'
import { shopName, whenPaid } from './words'

/** The document on a photo, where there is one: as it was drawn on this device, else that part of the photo. */
function Proof({ m }: { m: Media }) {
  const sheet = cachedPaper(m), corners = m.props.paper?.corners
  if (sheet) return <img src={sheet.src} alt="" draggable={false} className="size-full object-cover object-top" />
  if (!hasPicture(m)) return <DocThumb m={m} className="size-full" />
  const xs = corners?.map((c) => c[0]) ?? [], ys = corners?.map((c) => c[1]) ?? [], x = Math.min(...xs), y = Math.min(...ys)
  return <MediaCrop m={m} shape={corners && { t: 'rect', x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }} size={36} className="size-full" />
}

/** One booking in a list. `here`: on the page of the shop, so it says when instead of where. */
export function BookingRow({ x: { m, b, date }, here }: { x: Booked; here?: boolean }) {
  const { doc } = useApp()
  const what = (b.items ?? []).slice(0, 4).map((i) => (i.thing ? thingTitle(doc, i.thing) : i.text)).join(', ')
  return (
    <ListRow onClick={() => openProof(m)}>
      <span className="size-9 shrink-0 overflow-hidden rounded-md bg-muted"><Proof m={m} /></span>
      <RowText title={here ? whenPaid(date) : b.to ? thingTitle(doc, b.to) : shopName(b.shop ?? '')} sub={[!here && whenPaid(date), what].filter(Boolean).join(' · ') || undefined} />
      <span className="text-sm font-medium tabular-nums">{money(b.amount, b.currency)}</span>
    </ListRow>
  )
}

const SHOWN = 5
/** On the page of an organisation: what was spent there, with the receipts. */
export function SpendingGroup({ id }: { id: string }) {
  const all = useBookings(), own = useMemo(() => all.filter((x) => x.b.to === id), [all, id]), [more, setMore] = useState(false)
  if (!own.length) return null
  const [first, ...others] = currencies(own).map((c) => money(sum(own.filter((x) => x.b.currency === c).map((x) => x.b.amount)), c))
  return (
    <Group title={tr('money.spent')} help="money">
      <div className="px-3 py-2.5">
        <div className="text-xl font-semibold tabular-nums">{first}</div>
        <div className="text-xs text-muted-foreground">{[tr('money.n-bookings', { n: own.length }), others.length > 0 && tr('money.also', { amounts: others.join(', ') })].filter(Boolean).join(' · ')}</div>
      </div>
      {(more ? own : own.slice(0, SHOWN)).map((x) => <BookingRow key={x.m.id} x={x} here />)}
      {!more && own.length > SHOWN && (
        <ListRow onClick={() => setMore(true)}>
          <span className="text-sm text-primary">{tr('money.all-purchases', { n: own.length })}</span>
        </ListRow>
      )}
    </Group>
  )
}
