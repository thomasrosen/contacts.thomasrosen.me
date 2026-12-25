import { FileText, Film, Image, Mic, Table2, Type } from 'lucide-react'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { docKind, takenAt, type DocKind, type Media } from '@/model/media'
import { textNow } from '@/model/mediaText'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { splitWhen } from '@/model/events'
import { fileType } from '../photo/MediaView'
import { timeText } from './format'

const ICONS: Record<DocKind, typeof FileText> = { pdf: FileText, table: Table2, text: Type, audio: Mic, image: Image, video: Film, file: FileText }
export const DocIcon = ({ m, className }: { m: Media; className?: string }) => {
  const Icon = ICONS[docKind(m)]
  return <Icon className={className} strokeWidth={1.5} />
}

/** "PDF · 3 Seiten · 4. März 1990" */
export function docSub(m: Media) {
  const { pages, table, seconds = m.props.video?.seconds } = m.props, kind = docKind(m)
  return [
    kind === 'text' ? 'Text' : kind === 'audio' ? 'Aufnahme' : fileType(m),
    pages && pages > 1 && `${pages} Seiten`,
    table && `${table.rows.toLocaleString('de')} Zeilen`,
    seconds && timeText(seconds),
    formatPartialDate(parseDateParts(splitWhen(takenAt(m)).date || new Date(m.createdAt).toISOString().slice(0, 10))),
  ].filter(Boolean).join(' · ')
}

/** A document small: its first page, its first rows or words. `icon`: too small for words. */
export function DocThumb({ m, icon, className }: { m: Media; icon?: boolean; className?: string }) {
  const kind = docKind(m), drawn = kind === 'pdf' || kind === 'image' || kind === 'video'
  const src = useMediaSrc(m, 400, drawn)
  const table = m.props.table, text = !icon && (kind === 'text' || kind === 'file') ? textNow(m.id)?.parts.map((p) => p.text).join('\n').slice(0, 900) : ''
  return (
    <span className={cn('relative flex items-center justify-center overflow-hidden bg-white text-neutral-500 ring-1 ring-black/10 dark:ring-white/10', !src && (kind === 'audio' || icon || (!table && !text)) && 'bg-foreground/5 text-muted-foreground ring-0', className)}>
      {src ? (
        <img src={src} alt="" draggable={false} className="size-full object-cover object-top" />
      ) : !icon && kind === 'table' && table ? (
        <span className="absolute inset-0 text-[8px] leading-none text-neutral-700">
          {[table.columns.map((c) => c.name), ...table.sample].map((row, i) => (
            <span key={i} className={cn('flex border-b border-neutral-200', !i && 'bg-neutral-100 font-semibold')}>
              {row.slice(0, 4).map((v, j) => (
                <span key={j} className="min-w-0 flex-1 truncate border-r border-neutral-200 px-1 py-1.5">{v || '\u00a0'}</span>
              ))}
            </span>
          ))}
        </span>
      ) : text ? (
        <span className="absolute inset-0 p-3 text-[8px] leading-[1.5] break-words whitespace-pre-wrap text-neutral-700">{text.replace(/[*_#]+/g, '')}</span>
      ) : (
        <DocIcon m={m} className={icon ? 'size-1/2' : 'size-10'} />
      )}
    </span>
  )
}
