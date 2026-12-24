import type * as Y from 'yjs'
import { useApp } from '@/context'
import { createThing, displayName, findOrCreateOrg, getThing, kindOf, personSubInfo, val } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { createPlace, partsText, placeInfo, placeTitle } from '@/model/places'
import { KIND } from '@/model/schema'
import { splitFullName } from '@/model/vcardImport'
import { ThingAvatar } from '../ThingAvatar'

/** What can be in a picture: how it is called and shown is the same everywhere. */
export type TagKind = typeof KIND.person | typeof KIND.org | typeof KIND.place
export const TAG_KINDS: { kind: TagKind; add: string }[] = [
  { kind: KIND.person, add: 'Person hinzufügen' },
  { kind: KIND.org, add: 'Organisation hinzufügen' },
  { kind: KIND.place, add: 'Ort hinzufügen' },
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
  if (kind !== KIND.place) return personSubInfo(doc, id, t)
  const text = partsText(placeInfo(doc, id, t).parts).replace(/\s*\n\s*/g, ', ')
  return text === placeTitle(placeInfo(doc, id, t)) ? '' : text
}
export function ThingIcon({ id, size = 32 }: { id: string; size?: number }) {
  const { doc } = useApp()
  const t = getThing(doc, id)
  if (kindOf(t) !== KIND.place) return <ThingAvatar thing={t} size={size} />
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[22%] bg-muted ring-1 ring-black/5 ring-inset dark:ring-white/10" style={{ width: size, height: size, fontSize: size * 0.55 }}>
      {val(t, 'emoji') || '📍'}
    </span>
  )
}
/** Something new with that name. */
export function createNamed(doc: Y.Doc, user: string, kind: TagKind, name: string) {
  if (kind === KIND.org) return findOrCreateOrg(doc, user, name)
  if (kind === KIND.place) return createPlace(doc, user, { name })
  return createThing(doc, user, KIND.person, splitFullName(name))
}
