import { useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { jsonBody, request } from '@/browser/page'
import { findFaces, facePrints } from './faces'
import { canMatch, whoIs } from './faceMatch'
import { FILE, type Filter } from './filter'
import { drawable, fileHash, readFileInfo } from './mediaFile'
import type { Likes, Similar } from './mediaFar'
import { mediaOf, useLibraryChanges, useMediaVersion } from './mediaStore'
import { likeOf, type Like } from './photoAlike'
import { colorsOf } from './photoLook'
import { printOfPicture } from './photoPrintOf'
import { parseGeo } from './places'
import { askSeeing } from './seeing'
import { useStacks } from './stacked'
import type { Pictured } from './stacks'
import type { Token } from './token'

/*
 * Looking for photos with a picture: one of the library, or a file that is only looked at here and not
 * added. In the search that is a token `like` (all that are similar) or `stack` (only those in one stack
 * with it), and a token `hint` for each thing that makes others more similar: who is on it, where it was
 * taken. Whoever takes a hint away looks without it.
 */

/** A file that was read here; gone when the app is loaded anew. */
type Read = Pictured & { name: string; src: string; like: Like }
const read = new Map<string, Read>()
export const readFileOf = (id: string) => read.get(id)

const hintsOf = (like: Like): Token[] => [
  ...like.tags.filter((t) => t.startsWith('on:')).map((t) => ({ k: 'hint' as const, id: t.slice(3) })),
  ...(like.spot ? [{ k: 'hint' as const, id: `geo:${like.spot[1].toFixed(5)},${like.spot[0].toFixed(5)}` }] : []),
]
/** What is put into the search to look for photos like this one. */
export function lookFor(id: string, k: 'like' | 'stack' = 'like'): Token[] {
  const m = mediaOf(id), like = read.get(id)?.like ?? (m && likeOf(m))
  return [{ k, id }, ...(like ? hintsOf(like) : [])]
}

let count = 0
/** Looks at a file without adding it; undefined: there is no picture of it to be had here. */
export async function readPicture(doc: Y.Doc, file: File): Promise<Token[] | undefined> {
  const [hash, info, picture] = await Promise.all([fileHash(file), readFileInfo(file), drawable(file, file.name)])
  if (!picture) return
  try {
    const { width: w, height: h } = picture, k = Math.min(1, 1600 / Math.max(w, h)), small = new OffscreenCanvas(Math.round(w * k), Math.round(h * k))
    small.getContext('2d')!.drawImage(picture, 0, 0, small.width, small.height)
    const blob = await small.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    // either can fail without a net, the rest is still something to look for
    const [seen, people] = await Promise.all([
      askSeeing(picture, 'things').then((a) => a.look?.seen, (err) => (console.error('look', err), undefined)),
      canMatch() ? findFaces(blob).then(async (faces) => (faces.length ? whoIs(doc, await facePrints(blob, faces)) : [])).catch((err) => (console.error('faces', err), [])) : [],
    ])
    const props = { ...info.props, dhash: printOfPicture(picture), colors: colorsOf(picture), ...(seen ? { seen } : {}) }
    const about = { hash, w, h, props }, id = `${FILE}${++count}`
    const like = { ...likeOf({ ...about, id, links: people.map((thing) => ({ id: thing, thing })), createdAt: 0 } as unknown as Parameters<typeof likeOf>[0]) }
    read.set(id, { ...about, name: file.name, src: URL.createObjectURL(blob), like })
    return lookFor(id)
  } finally {
    picture.close()
  }
}

/** Whoever only pages through photos asks for none of them. */
const SOON = 200
/** How long an answer holds while things change. */
const REST = 10_000
/** What this browser's server says; the last answer stays until there is a new one. */
export function useLikes(q: Similar | null): Likes | undefined {
  const changes = useLibraryChanges(), key = q ? JSON.stringify(q) : ''
  const [kept, setKept] = useState<{ key: string; at: number; of: number; data: Likes }>()
  const known = kept?.key === key ? kept : undefined
  useEffect(() => {
    if (!key || known?.of === changes) return
    let alive = true
    const t = setTimeout(() => {
      request('/media/find/similar', { ...jsonBody(JSON.parse(key)) }).then((r) => r.json()).then((data: Likes) => alive && setKept({ key, at: Date.now(), of: changes, data }), (err) => console.error('similar', err))
    }, known ? Math.max(0, known.at + REST - Date.now()) : SOON)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, changes])
  return known?.data
}

/** Which photos the search allows because of the picture in it, in their order. undefined: there is none in it; `ids` undefined: not known yet. */
export function useLikeThis(doc: Y.Doc, filter: Filter | null): { ids?: string[] } | undefined {
  const token = filter?.tokens.find((t) => t.k === 'like' || t.k === 'stack'), id = token?.id ?? '', hints = filter?.tokens.filter((t) => t.k === 'hint').map((t) => t.id).join(' ') ?? ''
  const media = useMediaVersion(), stacks = useStacks(doc, !!token && !id.startsWith(FILE)), file = read.get(id)
  const q = useMemo((): Similar | null => {
    const m = mediaOf(id), like = file?.like ?? (m && likeOf(m)), said = hints ? hints.split(' ') : []
    if (!like || (token?.k === 'stack' && !file)) return null
    const geo = said.find((h) => h.startsWith('geo:'))
    const now: Like = { ...like, tags: [...like.tags.filter((t) => !t.startsWith('on:')), ...said.filter((h) => h !== geo).map((h) => `on:${h}`)], spot: geo ? parseGeo(geo.slice(4)) : undefined }
    return file ? { like: now, file: { hash: file.hash, w: file.w, h: file.h, props: file.props } } : { id, like: now }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token?.k, file, hints, media])
  const likes = useLikes(q)
  return useMemo(() => {
    if (!token) return
    const own = file ? (likes?.stack ?? []) : (stacks.get(id) ?? [id])
    if (token.k === 'stack') return { ids: file && !likes ? undefined : own }
    return { ids: likes && [...own, ...likes.similar.filter((x) => !own.includes(x))] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token?.k, id, file, likes, stacks])
}
