import { tr } from '@/i18n'
import { CalendarDays, Lightbulb, CircleCheck } from '@/components/icons'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { createThing, displayName, findOrCreateOrg, getThing, kindOf, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { createPlace, partsText, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { topicFor } from '@/model/topics'
import { eventOf, whenText } from '@/model/events'
import { dueText, taskOf } from '@/model/tasks'
import { splitFullName } from '@/model/vcardImport'
import { PlaceSign } from '../PlaceSign'
import { ThingAvatar } from '../ThingAvatar'
import { intoAreas } from '@/model/areas/route'

/** What can be in a picture: how it is called and shown is the same everywhere. */
export type TagKind = typeof KIND.person | typeof KIND.org | typeof KIND.place | typeof KIND.topic
export const TAG_KINDS: { kind: TagKind; add: string }[] = [
  { kind: KIND.person, add: tr('common.person-add') },
  { kind: KIND.org, add: tr('common.org-add') },
  { kind: KIND.place, add: tr('common.place-add') },
  { kind: KIND.topic, add: tr('photoThings.add') },
]

export const thingTitle = (doc: Y.Doc, id: string) => {
  const t = getThing(doc, id)
  return t && kindOf(t) === KIND.place ? placeTitle(placeInfo(doc, id, t)) : displayName(t)
}
/** The line under a name. */
export function thingSub(doc: Y.Doc, id: string) {
  const t = getThing(doc, id), kind = kindOf(t)
  if (!t) return ''
  if (kind === KIND.org) return orgSubInfo(doc, id, t)
  if (kind === KIND.event) return whenText(eventOf(id, t))
  if (kind === KIND.task) return dueText(taskOf(id, t))
  if (kind === KIND.topic) return ''
  if (kind !== KIND.place) return personSubInfo(doc, id, t)
  const text = partsText(placeInfo(doc, id, t).parts).replace(/\s*\n\s*/g, ', ')
  return text === placeTitle(placeInfo(doc, id, t)) ? '' : text
}
export function ThingIcon({ id, size = 32 }: { id: string; size?: number }) {
  const { doc } = useApp()
  const t = getThing(doc, id), kind = kindOf(t)
  if (kind === KIND.person || kind === KIND.org) return <ThingAvatar thing={t} size={size} />
  if (kind === KIND.place) return <PlaceSign id={id} size={size} />
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[22%] bg-muted ring-1 ring-black/5 ring-inset dark:ring-white/10" style={{ width: size, height: size, fontSize: size * 0.55 }}>
      {kind === KIND.event ? <CalendarDays className="size-1/2 text-muted-foreground" /> : kind === KIND.task ? <CircleCheck className="size-1/2 text-muted-foreground" /> : <Lightbulb className="size-1/2 text-muted-foreground" />}
    </span>
  )
}
/** Something new with that name; a thing that is there already is taken. `near`: the areas of the photo or file it is named on, where it goes then. */
export function createNamed(doc: Y.Doc, user: string, kind: TagKind, name: string, near: string[] = []): string {
  const make = () => {
    if (kind === KIND.org) return findOrCreateOrg(doc, user, name)
    if (kind === KIND.place) return createPlace(doc, user, { name })
    if (kind === KIND.topic) return topicFor(doc, user, name)
    return createThing(doc, user, KIND.person, splitFullName(name))
  }
  return near.length ? intoAreas(doc, near, make) : make()
}
