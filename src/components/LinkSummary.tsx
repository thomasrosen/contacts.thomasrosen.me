import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { ArrowLeft, ArrowLeftRight, ArrowRight } from '@/components/icons'
import { useApp } from '@/context'
import { categoryOf, linkApprox, linkEnded, linkLabel, linkNick, val, type Link, dateVal } from '@/model/ops'
import { formatPeriod } from '@/model/period'
import { cn } from '@/lib/utils'
import { LinkMark } from './Mark'

const DirIcon = ({ d }: { d: 'out' | 'in' | 'both' }) =>
  d === 'both' ? <ArrowLeftRight className="size-3" /> : d === 'out' ? <ArrowRight className="size-3" /> : <ArrowLeft className="size-3" />

/** Kind of connection (as badge), role and period of one connection, read from `id`. */
export function LinkSummary({ l, id, dot = true }: { l: Link; id: string; dot?: boolean }) {
  const { doc } = useApp()
  const cat = categoryOf(doc, l.category)
  const label = linkLabel(cat, l, id)
  const own = linkNick(doc, l, id), other = linkNick(doc, l, l.from === id ? l.to : l.from)
  const detail = [other?.name, own && tr('linkDetails.as', { name: own.name }), wordText(doc, val(l.t, 'role').trim()), formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))].filter(Boolean).join(' · ')
  return (
    <>
      <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
          {dot && <LinkMark c={{ color: label.color, icon: cat.icon }} className={cn(cat.icon ? 'text-xs' : 'size-2', linkEnded(l) && 'opacity-50')} />}
          {label.text}
          {label.arrow && <DirIcon d={label.arrow} />}
        </span>
      </span>
      {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
    </>
  )
}
