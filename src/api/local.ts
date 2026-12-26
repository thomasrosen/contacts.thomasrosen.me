import type * as Y from 'yjs'
import type { Media } from '../model/media'
import { addFile, library, loadExif, mediaBlob, mediaFile, mediaOf, patchMedia } from '../model/mediaStore'
import { mediaTextOf, openText } from '../model/mediaText'
import { uid } from '../model/ops'
import { resizePhoto, storePhoto } from '../model/photos'
import { ACTIONS, runAction, type Library } from './index'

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
  all: () => [...library().live, ...library().trash],
  change: async (id, patch) => {
    patchMedia(id, { ...patch, by })
    return there(id)
  },
  add: async ({ name, mime, data, props, links }) => there(await addFile(new File([data as Uint8Array<ArrayBuffer>], name, { type: mime }), by, links, props)),
  text: async (id) => (await mediaTextOf(id))?.parts ?? null,
  write: async (id, text) => {
    const open = await openText(id)
    open.text.doc!.transact(() => {
      open.text.delete(0, open.text.length)
      open.text.insert(0, text)
    })
    open.close()
  },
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

export const act = (doc: Y.Doc, user: string, name: string, input?: unknown) => runAction(ACTIONS, { doc, user, library: port(user), may: () => true }, name, input)
/** What there is, to look it up in the console. */
export const names = () => [...ACTIONS.values()].map((a) => ({ name: a.name, about: a.about }))
