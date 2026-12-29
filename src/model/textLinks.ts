import type * as Y from 'yjs'
import type { Media } from './media'
import { library, mediaOf, patchMedia } from './mediaStore'
import { mentioning } from './mentions'
import { openText, searchTexts, textNow, textsVersion } from './mediaText'
import { mediaIn } from './facts'
import { memoDoc } from './ops'
import { fold } from './text'
import { fileNames, foundIn, isSure, linkSource, wordsFor, type FileName, type Found } from './textFind'

/*
 * What the texts on this device name (textFind.ts), kept as long as neither they nor the names in the
 * address book change. In a written text it can be linked; what was read shows it by itself.
 */

let titles: { live: Media[]; files: FileName[] } | undefined
/** Every file with a title; the same list as long as no title changes. */
export function files(): FileName[] {
  const { live } = library()
  if (titles?.live === live) return titles.files
  const now = fileNames(live), was = titles?.files
  const same = was?.length === now.length && now.every((f, i) => f.id === was[i].id && f.title === was[i].title)
  titles = { live, files: same ? was! : now }
  return titles.files
}

type Kept = { m: Media; parts: unknown; files: FileName[]; found: Found[] }
/** Anew whenever a name, number or address changes. */
const kept = (doc: Y.Doc) => memoDoc(doc, 'textLinks', { keys: ['givenName', 'familyName', 'additionalName', 'nickname', 'name', 'label', 'title', 'adr', 'geo', 'tel', 'email'] }, () => ({ found: new Map<string, Kept>(), naming: new Map<string, { live: Media[]; texts: number; list: Media[] }>() }))

const partsOf = new Map<string, { text: string; parts: { text: string }[] }>()
/** What a file names. */
export function foundOf(doc: Y.Doc, m: Media): Found[] {
  let parts: { text: string }[] = textNow(m.id)?.parts ?? []
  if (!parts.length) return []
  // a written text is put together anew each time
  if (m.props.written) {
    const was = partsOf.get(m.id)
    if (was?.text === parts[0].text) parts = was.parts
    else partsOf.set(m.id, { text: parts[0].text, parts })
  }
  const all = kept(doc).found, known = all.get(m.id), titled = files()
  if (known?.m === m && known.parts === parts && known.files === titled) return known.found
  const found = foundIn(doc, m, parts, titled)
  all.set(m.id, { m, parts, files: titled, found })
  return found
}

/** Pictures, videos and PDFs in which somebody or something can be read, without a doubt. `id` as in facts: files with `media:`. */
export function readingOf(doc: Y.Doc, id: string): Media[] {
  const { naming } = kept(doc), { live } = library(), texts = textsVersion(), known = naming.get(id)
  if (known?.live === live && known.texts === texts) return known.list
  const file = mediaIn(id), title = file ? files().find((f) => f.id === file)?.title : undefined
  const maybe = new Set(live.filter((m) => Object.values(m.props.means ?? {}).some((ids) => ids.includes(id))).map((m) => m.id))
  if (!file || title) for (const words of wordsFor(doc, id, title)) for (const x of searchTexts(words).keys()) maybe.add(x)
  const list = [...maybe].flatMap((x) => mediaOf(x) ?? []).filter((m) => m.id !== file && !m.props.written && !m.deletedAt && !m.purged && !m.props.comment && foundOf(doc, m).some((f) => isSure(f) && f.ids.includes(id)))
  list.sort((a, b) => b.createdAt - a.createdAt)
  naming.set(id, { live, texts, list })
  return list
}
/** Every text that names somebody or something: linked in it, or read in it. */
export const naming = (doc: Y.Doc, id: string): Media[] => [...new Set([...mentioning(doc, id), ...readingOf(doc, id)])]

/** Links what was found in a written text; everything else in it stays, and with it the cursors there. */
export async function linkFound(m: Media, found: Found[]) {
  const o = await openText(m.id)
  try {
    const now = o.text.toString()
    // from the end on, so that what is before stays where it was
    const all = found.filter((f) => f.ids.length && now.slice(f.from, f.to) === f.words).sort((a, b) => b.from - a.from)
    o.text.doc!.transact(() => {
      for (const f of all) {
        o.text.delete(f.from, f.to - f.from)
        o.text.insert(f.from, linkSource(f.words, [{ ...f, from: 0, to: f.words.length }]))
      }
    })
  } finally {
    o.close()
  }
}
/** What words in it mean, said by somebody: linked where it is written, else kept with the file. No `ids`: nothing. */
export function sayMeant(m: Media, user: string, f: Found, ids: string[]) {
  if (m.props.written && ids.length) return linkFound(m, [{ ...f, ids }])
  patchMedia(m.id, { by: user, props: { means: { ...m.props.means, [fold(f.words)]: ids } } })
}
