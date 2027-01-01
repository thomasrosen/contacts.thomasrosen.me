import type { CSSProperties } from 'react'
import { useApp } from '@/context'
import { isNote } from '@/model/media'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { mediaIn } from '@/model/facts'
import { isDateId } from '@/model/factDates'
import { isPlaceId } from '@/model/factPlaces'
import { guideOf } from '@/model/documents'
import { meant } from '@/model/mentions'
import { getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { tr } from '@/i18n'
import type * as Y from 'yjs'
import { lookOf, nameOf, usePics, type MarkLook } from './facts/marks'
import { GUIDE_ICONS } from './doc/DocThumb'
import { useOpenLinked } from './facts/open'
import { closeComments } from './comments/commenting'
import { refOf } from './picks'
import { Building, CalendarDays, CircleCheck, FileText, Image, Lightbulb, MapPin, StickyNote, User, type IconType } from './icons'

/** The sign for a kind of thing as a picture for CSS, for those without a picture of their own. */
const drawn = (Icon: IconType) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 -960 960 960'><path d='${Icon.path}'/></svg>`)}")`
function iconOf(doc: Y.Doc, id: string) {
  const media = mediaIn(id) && mediaOf(mediaIn(id)), guide = media && guideOf(media)?.kind, kind = kindOf(getThing(doc, id))
  if (media) return guide ? GUIDE_ICONS[guide] : isNote(media) ? StickyNote : /^(image|video)\//.test(media.mime) ? Image : FileText
  return isDateId(id) || kind === KIND.event ? CalendarDays : kind === KIND.task ? CircleCheck : isPlaceId(id) || kind === KIND.place ? MapPin : kind === KIND.org ? Building : kind === KIND.person ? User : Lightbulb
}

/**
 * How a mention in a text looks: words that mean somebody as in a fact, with the small picture
 * before them; without words of its own a chip with the name as it is now.
 */
export function mentionLook(doc: Y.Doc, given: string[], words: string | undefined, pic: ReturnType<typeof usePics>): MarkLook & { ids: string[]; words: string } {
  const ids = given.flatMap((id) => meant(doc, id) || []), name = ids.map((id) => nameOf(doc, id)).join(', ') || tr('common.unknown')
  if (!ids.length) return { ids, words: words ?? name, className: words === undefined ? 'mention-chip opacity-60' : '', title: name, data: {}, style: {} }
  const look = lookOf(doc, { words: words ?? name, at: 0, ids, guess: false, many: ids.length > 1 }, pic)
  if (words !== undefined) return { ...look, ids, words }
  const icon = !look.data['data-pics'] && !look.data['data-day']
  return { ...look, ids, words: name, className: 'mention-chip', data: icon ? { 'data-icon': '' } : look.data, style: icon ? { '--icon': drawn(iconOf(doc, ids[0])) } : look.style }
}

/** Somebody or something mentioned in a text that is only read; opens it. */
export function Mention({ ids, words }: { ids: string[]; words?: string }) {
  const { doc } = useApp(), openLinked = useOpenLinked()
  const open = (id: string) => (closeComments(), openLinked(id))
  useMediaVersion()
  const pic = usePics(doc, [{ words: '', at: 0, ids: ids.map((id) => meant(doc, id)), guess: false, many: false }])
  const look = mentionLook(doc, ids, words, pic), to = look.ids[0]
  return (
    <span
      role={to ? 'link' : undefined}
      tabIndex={to ? 0 : undefined}
      title={look.title}
      className={look.className}
      style={look.style as CSSProperties}
      {...look.data}
      {...refOf(doc, ids, words !== undefined)}
      onClick={(e) => to && (e.stopPropagation(), e.preventDefault(), open(to))}
      onKeyDown={(e) => to && e.key === 'Enter' && (e.stopPropagation(), e.preventDefault(), open(to))}
    >
      {look.words}
    </span>
  )
}
