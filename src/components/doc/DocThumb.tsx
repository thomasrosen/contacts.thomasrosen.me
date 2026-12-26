import { FileText, Film, Image, Mic, Package, Table2, Type } from 'lucide-react'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { docKind, isPacked, takenAt, type DocKind, type Media } from '@/model/media'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { splitWhen } from '@/model/events'
import { fileType } from '../photo/MediaView'
import { timeText } from './format'

const ICONS: Record<DocKind, typeof FileText> = { pdf: FileText, table: Table2, text: Type, audio: Mic, image: Image, video: Film, file: FileText }
export const DocIcon = ({ m, className }: { m: Media; className?: string }) => {
  const Icon = isPacked(m) ? Package : ICONS[docKind(m)]
  return <Icon className={className} strokeWidth={1.5} />
}

const WORDS: Partial<Record<DocKind, string>> = { image: 'Foto', video: 'Video', audio: 'Audio', text: 'Text', table: 'Tabelle', pdf: 'PDF' }
/** When it is from, and what it is: "4. März 1990" and "PDF · 3 Seiten". */
export function docFacts(m: Media): [when: string, what: string] {
  const { pages, table, seconds = m.props.video?.seconds } = m.props, kind = docKind(m)
  const what = [
    WORDS[kind] ?? fileType(m),
    pages && pages > 1 && `${pages} Seiten`,
    table && `${table.rows.toLocaleString('de')} Zeilen`,
    seconds && timeText(seconds),
  ]
  return [formatPartialDate(parseDateParts(splitWhen(takenAt(m)).date || new Date(m.createdAt).toISOString().slice(0, 10))), what.filter(Boolean).join(' · ')]
}
export const docSub = (m: Media) => docFacts(m).join(' · ')

/** A file very small, in a line of a list: its picture or first page, else a sign for its kind. */
export function DocThumb({ m, className }: { m: Media; className?: string }) {
  const src = useMediaSrc(m, 400, ['pdf', 'image', 'video'].includes(docKind(m)))
  return (
    <span className={cn('relative flex items-center justify-center overflow-hidden', src ? 'bg-white ring-1 ring-black/10 dark:ring-white/10' : 'bg-foreground/5 text-muted-foreground', className)}>
      {src ? <img src={src} alt="" draggable={false} className="size-full object-cover object-top" /> : <DocIcon m={m} className="size-1/2" />}
    </span>
  )
}
