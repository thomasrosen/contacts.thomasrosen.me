import type * as Y from 'yjs'
import type { Media } from '../model/media'
import type { Piles } from '../model/mediaFar'
import { addFile, allMedia, bringMedia, mediaOf, patchMedia } from '../model/mediaStore'
import { loadExif, mediaBlob, mediaFile } from '../model/mediaPictures'
import { loadTexts, mediaTextOf, searchTexts, setText, textVersions, writtenTexts } from '../model/mediaText'
import { mentionsIn } from '../model/writtenText'
import { uid } from '../model/ops'
import { resizePhoto, storePhoto } from '../model/photos'
import { jsonBody, request } from '../browser/page'
import type { Permission } from './permissions'
import { ACTIONS, BATCH, runAction, runSteps, stepsOf, type Library } from './index'

/*
 * The actions on this device: on what it has, offline too, for whoever is signed in and without an API key.
 * The changes go to the server like those made by hand. App.tsx puts it on the page as `contacts(name, input)`.
 */

const there = (id: string): Media => {
  const m = mediaOf(id)
  if (!m) throw new Error(`no media ${id}`)
  return m
}
const bytes = async (b: Blob | null) => b && { mime: b.type, data: new Uint8Array(await b.arrayBuffer()) }

const port = (by: string): Library => ({
  all: allMedia,
  change: async (id, patch) => {
    await bringMedia([id])
    patchMedia(id, { ...patch, by })
    return there(id)
  },
  add: async ({ name, mime, data, props, links }) => there(await addFile(new File([data as Uint8Array<ArrayBuffer>], name, { type: mime }), by, links, props, { fresh: !!(props.comment || props.transcriptOf) })),
  text: async (id) => (await mediaTextOf(id))?.parts ?? null,
  dated: async () => (await request('/media/find/dates')).json(),
  piles: async (q) => ((await (await request('/media/find/piles', jsonBody(q))).json()) as Piles).items!,
  mentions: async () => loadTexts().then(() => writtenTexts().flatMap(([media, text]) => [...new Set(mentionsIn(text).flatMap((m) => m.ids))].map((thing) => ({ thing, media })))),
  reading: async (words) => loadTexts().then(() => [...new Set(words.flatMap((w) => [...searchTexts(w).keys()]))]),
  versions: textVersions,
  write: setText,
  exif: loadExif,
  data: async (m, size) => bytes(size === 'original' ? await mediaFile(m) : await mediaBlob(m, size)),
  cut: async (m, at) => {
    const picture = await mediaBlob(m, 1600)
    if (!picture) throw new Error('no picture to cut from')
    const id = uid()
    await storePhoto(id, await resizePhoto(picture, at && { t: 'circle', ...at }))
    return id
  },
})

/** `may`: less than everything, for the chat (model/chatTools.ts). */
export async function act(doc: Y.Doc, user: string, name: string, input?: unknown, may: (p: Permission) => boolean = () => true): Promise<unknown> {
  const run = (n: string, i?: unknown) => runAction(ACTIONS, { doc, user, library: port(user), may }, n, i)
  if (name !== BATCH) return run(name, input)
  const steps = stepsOf(ACTIONS, input, (a) => a.effect === 'danger')
  if (typeof steps === 'string') throw new Error(steps)
  return { steps: await runSteps(steps, (s) => run(s.tool, s.input).then((result) => ({ result }), (err: Error) => ({ error: err.message }))) }
}
/** What there is, to look it up in the console. */
export const names = () => [...ACTIONS.values()].map((a) => ({ name: a.name, about: a.about }))
