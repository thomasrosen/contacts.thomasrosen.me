import { factModel, similarModel } from './aiLocal'
import { emptyPictures, recount, removableBytes, setLimit, tidy } from './mediaKeep'
import { keepSheets } from './mediaStore'
import { emptyTiles, tileStats } from './tiles'

/*
 * What can be removed from this device without losing anything: it is loaded again when it is
 * needed. The address book, what is not sent yet and the smallest previews are not part of it.
 */

export type CachePart = 'photos' | 'map' | 'facts' | 'similar'

/** What removing each would free. */
export async function cacheSizes(): Promise<Record<CachePart, number>> {
  const none = () => 0
  const model = (m: typeof factModel | typeof similarModel) => (m.use.getState().state === 'ready' ? m.bytes : 0)
  const [photos, map] = await Promise.all([removableBytes().catch(none), tileStats().then((t) => t.bytes, none)])
  return { photos, map, facts: model(factModel), similar: model(similarModel) }
}

export async function emptyCache(parts: CachePart[]) {
  if (parts.includes('photos')) await emptyPictures()
  if (parts.includes('map')) await emptyTiles()
  if (parts.includes('facts')) await factModel.forget()
  if (parts.includes('similar')) await similarModel.forget()
}

/** How much pictures and files may take on this device from now on. */
export async function limitPictures(bytes: number) {
  setLimit(bytes)
  // laid maps have a share of it
  await keepSheets()
  recount()
  await tidy()
}
