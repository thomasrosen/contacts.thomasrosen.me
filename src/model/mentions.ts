import type * as Y from 'yjs'
import { linkedNow, mediaPage } from './facts'
import type { Media } from './media'
import { library, mediaOf } from './mediaStore'
import { textsVersion, writtenTexts } from './mediaText'
import { resolveWho } from './ops'
import { mentionsIn } from './writtenText'

/*
 * Who and what is mentioned in the texts on this device (`@{ID}`, writtenText.ts), so that a page
 * can show at once where. Each text is only looked through again when it changed. The server has a
 * table for the same (src/server/mediaText.ts).
 */

/** Whom an ID in a text means now, as facts say it: somebody may have been merged, and files have a prefix. '' when nobody. */
export const meant = (doc: Y.Doc, id: string) => linkedNow(doc, id) || (mediaOf(id) ? mediaPage(id) : '')

const known = new Map<string, { text: string; ids: string[] }>()
let index = { version: -1, by: new Map<string, string[]>() }
/** Every ID that is written somewhere, with the texts it is in. */
function written() {
  const version = textsVersion()
  if (index.version === version) return index.by
  const by = new Map<string, string[]>()
  for (const [id, text] of writtenTexts()) {
    let k = known.get(id)
    if (k?.text !== text) known.set(id, (k = { text, ids: [...new Set(mentionsIn(text).flatMap((m) => m.ids))] }))
    for (const x of k!.ids) by.set(x, [...(by.get(x) ?? []), id])
  }
  index = { version, by }
  return by
}
/** Everybody and everything a text of this device mentions, as facts say it: files with `media:`. */
export function mentionedBy(doc: Y.Doc, text: string): string[] {
  written()
  return [...new Set((known.get(text)?.ids ?? []).map((id) => meant(doc, id)).filter(Boolean))]
}
/** Whom and what every text here names, notes and comments too, and whom it was linked with. Without the texts of facts: those are facts. */
export function namedInTexts(doc: Y.Doc): Map<string, string[]> {
  written()
  const out = new Map<string, string[]>(), { live, comments } = library()
  for (const m of [...live, ...comments]) {
    const text = known.get(m.id)
    if (!text) continue
    const ids = new Set([...text.ids.map((id) => meant(doc, id)), ...m.links.map((l) => resolveWho(doc, l.thing))].filter(Boolean))
    if (ids.size) out.set(m.id, [...ids])
  }
  return out
}
/** The texts that mention somebody or something, the newest first. */
export function mentioning(doc: Y.Doc, id: string): Media[] {
  const live = new Set([...library().live, ...library().comments])
  const found = [...written()].flatMap(([x, texts]) => (x === id || meant(doc, x) === id ? texts : []))
  return [...new Set(found)].flatMap((x) => mediaOf(x) ?? []).filter((m) => live.has(m) && !m.deletedAt).sort((a, b) => b.createdAt - a.createdAt)
}

/** What is typed after an @, to look for it: from the beginning of a word on. */
export const TYPED = /(?:^|[\s([{„"'])@((?:[\p{L}\p{N}][\p{L}\p{N} .'’-]{0,30})?)$/u
