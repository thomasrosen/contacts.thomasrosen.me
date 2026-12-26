import { useState, type ComponentType } from 'react'
import { Star } from '@/components/icons'
import { eventOf, subEvents } from '@/model/events'
import { liveFacts } from '@/model/facts'
import { mediaOf } from '@/model/mediaStore'
import { getThing, propsOf } from '@/model/ops'
import { placeInfo } from '@/model/places'
import { ME, type Seeded } from './data'
import { GIVEN } from './given'
import { idOf } from './catalog'
import { bare, canGuess, isFunction } from './guess'
import type { Component, Prop } from './types'

/*
 * Gives a component what it needs to be shown, going by the names and types of its props, so that a
 * new one is on the page without anybody doing something. What can't be guessed stands in given.tsx.
 */

export type Props = Record<string, unknown>

function guess(p: Prop, s: Seeded): unknown {
  const { doc } = s.sync, thing = getThing(doc, 'mira')
  if (isFunction(p)) return () => {}
  if (p.name === 'open') return true
  if (p.values) return p.initial ?? p.values[0]
  switch (bare(p)) {
    case 'Y.Doc': return doc
    case 'YThing': return thing
    case 'Media': return mediaOf('photo-1')
    case 'EventInfo': return eventOf(s.ids.night, getThing(doc, s.ids.night)!)
    case 'EventInfo[]': return subEvents(doc, s.ids.night)
    case 'PlaceInfo': return placeInfo(doc, s.ids.hill)
    case 'Fact': return liveFacts(doc)[0]
    case 'PresenceState[]': return [{ user: { id: 'amir', name: 'Amir Haddad', color: '#0891b2', colorLight: '#0891b233' } }]
    case 'IconType': return Star
    case 'ReactNode': return p.name === 'icon' || p.name === 'picture' ? <Star className="size-5" /> : { title: 'Titel', children: 'Inhalt', label: 'Name' }[p.name] ?? 'Text'
    case 'string': return { id: ME, user: ME, a: 'mira', b: 'jonas', thingId: ME, value: '' }[p.name] ?? { label: 'Name', placeholder: 'Eingeben', title: 'Titel', text: 'Ein kurzer Text' }[p.name] ?? 'Beispiel'
    case 'number': return 160
    case 'string[]': return p.name === 'ids' ? ['mira', 'jonas', 'sofia'] : []
  }
  if (p.name === 'propId') return propsOf(thing, 'note')[0]?.[0]
  if (p.name === 'prop') return propsOf(thing, 'note')[0]?.[1]
  return []
}

const givenFor = (c: Component) => GIVEN[`${idOf(c.file)}#${c.name}`]

/** The props for an example; null: nobody knows what it needs. */
export function fill(c: Component, s: Seeded): Props | null {
  const own = givenFor(c)
  if (own === null) return null
  const given = own?.(s) ?? {}, wanted = c.props.filter((p) => !p.optional && !(p.name in given))
  return wanted.every(canGuess) ? { ...Object.fromEntries(wanted.map((p) => [p.name, guess(p, s)])), ...given } : null
}

/** What an `on…` belongs to: `onChange` changes `value`, `onOpenChange` `open`, `onApprox` `approx`. */
function changes(c: Component, name: string, props: Props) {
  const what = /^on(?:([A-Z]\w*)Change|([A-Z]\w*))$/.exec(name)?.slice(1).find(Boolean)
  const key = what && what[0].toLowerCase() + what.slice(1)
  if (name === 'onChange' || name === 'onValueChange') return 'value' in props ? 'value' : 'checked'
  return c.props.some((p) => p.name === key && !isFunction(p)) ? key : undefined
}

/** The component with these props; what it changes is changed. */
export function Live({ c, as: As, props }: { c: Component; as: ComponentType<Props>; props: Props }) {
  const [now, setNow] = useState<Props>({})
  const wired = { ...props, ...now }
  for (const p of c.props) {
    if (!isFunction(p)) continue
    const key = changes(c, p.name, props)
    if (key) wired[p.name] = (v: unknown) => setNow((x) => ({ ...x, [key]: v }))
    // something that closes comes back, so it can be seen again
    if (key === 'open' || (p.name === 'onClose' && 'open' in props)) wired[p.name] = (v: unknown) => v !== true && (setNow((x) => ({ ...x, open: false })), setTimeout(() => setNow((x) => ({ ...x, open: true })), 900))
  }
  return <As {...wired} />
}
