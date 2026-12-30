import { locale, tr } from '@/i18n'
import { ChefHat, Code, FileText, Film, Handyman, Image, Mic, Package, StickyNote, Table, Type } from '@/components/icons'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { docKind, hasPicture, isCode, isNote, isPacked, takenAt, type DocKind, type Media } from '@/model/media'
import { guideOf } from '@/model/documents'
import { guideTime, mediaInGuide, type Guide, type GuideKind } from '@/model/guide'
import { mediaOf } from '@/model/mediaStore'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { splitWhen } from '@/model/events'
import { fileType } from '../photo/MediaView'
import { spanText, timeText } from './format'

const ICONS: Record<DocKind, typeof FileText> = { pdf: FileText, table: Table, text: Type, audio: Mic, image: Image, video: Film, file: FileText }
export const DocIcon = ({ m, className }: { m: Media; className?: string }) => {
  const guide = guideOf(m)?.kind, Icon = guide ? GUIDE_ICONS[guide] : isNote(m) ? StickyNote : isPacked(m) ? Package : isCode(m) ? Code : ICONS[docKind(m)]
  return <Icon className={className} />
}

/** A recipe and instructions look like what they are, not like any text. */
export const GUIDE_ICONS: Record<GuideKind, typeof FileText> = { recipe: ChefHat, howto: Handyman }
export const guideName = (kind: GuideKind) => (kind === 'recipe' ? tr('guide.recipe') : tr('guide.howto'))

const WORDS: Partial<Record<DocKind, string>> = { image: tr('common.photo'), video: tr('common.video'), audio: tr('common.audio'), text: tr('common.text'), table: tr('common.table'), pdf: 'PDF' }
/** When it is from, and what it is: "4. März 1990" and "PDF · 3 Seiten". */
export function docFacts(m: Media): [when: string, what: string] {
  const { pages, table, seconds = m.props.video?.seconds } = m.props, kind = docKind(m), guide = guideOf(m), time = guide && guideTime(guide)
  const what = [
    isNote(m) ? tr('common.note') : guide ? guideName(guide.kind) : ((!isCode(m) && WORDS[kind]) || fileType(m)),
    pages && pages > 1 && tr('docThumb.n-pages', { pages, n: pages }),
    kind === 'table' && table && tr('docThumb.n-rows', { rows: table.rows.toLocaleString(locale), n: table.rows }),
    seconds && timeText(seconds),
    time && spanText(time),
  ]
  return [formatPartialDate(parseDateParts(splitWhen(takenAt(m)).date || new Date(m.createdAt).toISOString().slice(0, 10))), what.filter(Boolean).join(' · ')]
}
export const docSub = (m: Media) => docFacts(m).join(' · ')

/** The picture that stands for a recipe: the big one at its top, else the first in it. */
export const coverOf = (g: Guide) => mediaInGuide(g).flatMap((id) => mediaOf(id) ?? []).find((m) => hasPicture(m) && !m.deletedAt)

/** A file very small, in a line of a list: its picture or first page, else a sign for its kind. */
export function DocThumb({ m, className }: { m: Media; className?: string }) {
  const guide = guideOf(m), shown = guide ? coverOf(guide) : m, src = useMediaSrc(shown, 400, !!shown && ['pdf', 'image', 'video'].includes(docKind(shown)))
  return (
    <span data-guide={guide ? true : undefined} className={cn('relative flex items-center justify-center overflow-hidden', guide && !src ? 'bg-(--guide-paper) text-(--guide-ink) ring-1 ring-(--guide-line)' : src ? 'bg-white ring-1 ring-black/10 dark:ring-white/10' : isNote(m) ? 'bg-comment/15 text-comment' : 'bg-foreground/5 text-muted-foreground', className)}>
      {src ? <img src={src} alt="" draggable={false} className="size-full object-cover object-top" /> : <DocIcon m={m} className="size-1/2" />}
    </span>
  )
}
