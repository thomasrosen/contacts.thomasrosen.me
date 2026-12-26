import { textsOf } from './words'
import type * as Y from 'yjs'
import { createThing, liveThings, propsOf, propValue } from './ops'
import { KIND, type YThing } from './schema'
import { fold } from './text'

/*
 * Things and subjects (kind `topic`): what facts name and photos show, besides people,
 * organisations, places and events. Props: `label` (merged ones have several). Some have `broader`
 * or `object` from a time when they said what kind of thing it is; nothing reads those now.
 */

/** "Oliven" and "Olive" are the same thing. */
export const stem = (s: string) => fold(s.trim()).replace(/(?<=.{3})(?:en|n|e|s)$/, '')

/** Every name a thing goes by. */
export const topicNames = (t: YThing) => propsOf(t, 'label').map(([, p]) => propValue(p)).filter((x) => x.trim()).flatMap((x) => Object.values(textsOf(t.doc, x)))

/** The thing of that name; made if there is none. */
export const topicFor = (doc: Y.Doc, user: string, name: string): string =>
  liveThings(doc, KIND.topic).find(([, t]) => topicNames(t).some((n) => stem(n) === stem(name)))?.[0] ?? createThing(doc, user, KIND.topic, [{ key: 'label', value: name.trim() }])
