import type { ReactNode } from 'react'
import type * as Y from 'yjs'
import { Lightbulb, MessageSquareText } from '@/components/icons'
import { tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { whenText } from '@/model/events'
import { idsIn } from '@/model/facts'
import { beginning } from '@/model/longText'
import { readable } from '@/model/markdown'
import { isNote } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { textNow } from '@/model/mediaText'
import { displayName, getThing, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { partsText, placeTitle } from '@/model/places'
import { dueText } from '@/model/tasks'
import { docFacts, DocThumb } from './doc/DocThumb'
import { DateTile } from './EventRow'
import type { Entry } from './everything'
import { PlaceSign } from './PlaceSign'
import { TaskCircle } from './tasks/parts'
import { ThingAvatar } from './ThingAvatar'

/** How an entry looks in a line of a list. `about`: what tells it apart, `when`: its date, `what`: its kind; each '' where there is none. */
export type Face = { icon: ReactNode; title: string; about: string; when: string; what: string }
const SIZE = 38
const round = 'flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5'

export const FactSign = () => <span className={round}><MessageSquareText /></span>

/** The same in the list of the address book and in that of the grid. `open`: it stands on blue. */
export function faceOf(doc: Y.Doc, e: Entry, open = false): Face {
  if (e.part === 'person') return { icon: <ThingAvatar thing={e.t} size={SIZE} />, title: e.name, about: personSubInfo(doc, e.id, e.t), when: '', what: tr('common.person') }
  if (e.part === 'org') return { icon: <ThingAvatar thing={e.t} size={SIZE} />, title: e.name, about: orgSubInfo(doc, e.id, e.t), when: '', what: tr('common.org') }
  if (e.part === 'place') return { icon: <PlaceSign id={e.place.id} size={SIZE} />, title: placeTitle(e.place), about: e.place.name ? partsText(e.place.parts).replace(/\s*\n\s*/g, ', ') : '', when: '', what: tr('common.place') }
  if (e.part === 'event') return { icon: <DateTile event={e.event} size={SIZE} />, title: e.event.title || tr('common.event'), about: '', when: whenText(e.event), what: tr('common.event') }
  if (e.part === 'task') return { icon: <span className={cn(round, 'bg-transparent')}><TaskCircle done={!!e.task.done} className={open ? 'border-white text-white' : undefined} /></span>, title: e.task.title || tr('common.task'), about: '', when: dueText(e.task), what: tr('common.task') }
  if (e.part === 'topic') return { icon: <span className={round}><Lightbulb /></span>, title: e.topic.name, about: e.topic.facts ? tr('topics.n-facts', { n: e.topic.facts }) : '', when: '', what: tr('common.thing') }
  if (e.part === 'fact') return { icon: <FactSign />, title: e.fact.text, about: [...new Set(idsIn(e.fact))].map((id) => displayName(getThing(doc, id))).filter(Boolean).slice(0, 2).join(', '), when: dayText(e.fact.at), what: tr('common.fact') }
  const m = mediaOf(e.id)
  // its entry comes in a moment
  if (!m) return { icon: <span className={cn(round, 'rounded-md')} />, title: '', about: '', when: '', what: '' }
  const [when, what] = docFacts(m)
  // a note is known by its words
  return { icon: <DocThumb m={m} className="size-[38px] shrink-0 rounded-md" />, title: docTitle(m), about: isNote(m) ? readable(beginning(textNow(m.id)?.parts ?? [], 300)).replace(/\s+/g, ' ').trim() : '', when, what }
}
/** All of it in one line below the name; what something is only says a file, all others look like it. */
export const faceLine = (e: Entry, { about, when, what }: Face) => [about, when, e.part === 'recipe' || e.part === 'note' || e.part === 'file' ? what : ''].filter(Boolean).join(' · ')
