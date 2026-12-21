import type * as Y from 'yjs'
import { LEVEL_FIELD, newestFirst, START_FIELD } from './languages'
import { liveThings, propsOf, propValue } from './ops'
import { KIND, type YProp, type YThing } from './schema'

/** One person with all their entries (levels) of a language, newest first. */
export type Speaker = { id: string; t: YThing; entries: YProp[] }

const primary = (tag: string) => tag.split('-')[0].toLowerCase()
const same = (p: YProp, tag: string, custom: string) => propValue(p).trim().toLowerCase() === tag.toLowerCase() && (!custom || String(p.get('label') ?? '').trim() === custom)

/**
 * Everyone who speaks a language (same tag; a name typed in by hand must match too), and, apart,
 * those with a related one: the same base language ("de" for Berlinerisch "de-x-berl1235", "de-AT" …).
 */
export function languageSpeakers(doc: Y.Doc, tag: string, custom = '') {
  const exact: Speaker[] = []
  const related: Speaker[] = []
  const base = primary(tag)
  for (const [id, t] of liveThings(doc, KIND.person)) {
    const props = propsOf(t, 'lang')
      .map(([, p]) => p)
      .filter((p) => propValue(p).trim())
    const mine = props.filter((p) => same(p, tag, custom))
    if (mine.length) {
      exact.push({ id, t, entries: newestFirst(mine, (p) => String(p.get(START_FIELD) ?? '')) })
      continue
    }
    const near = base !== 'und' ? props.filter((p) => primary(propValue(p).trim()) === base) : []
    if (near.length) related.push({ id, t, entries: newestFirst(near, (p) => String(p.get(START_FIELD) ?? '')) })
  }
  return { exact, related }
}

export const levelOf = (p: YProp) => String(p.get(LEVEL_FIELD) ?? '')
