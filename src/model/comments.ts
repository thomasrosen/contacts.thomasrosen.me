import type * as Y from 'yjs'
import { getThing, resolveWho, sameEntry } from './ops'
import { turnBy, turnOf, turnSpot, type CommentSpot, type Media } from './media'
import { library, mediaOf, patchMedia } from './mediaStore'
import { addText, openText, setText, writtenText } from './mediaText'
import { findMark } from './writtenText'

/*
 * Notes on a file, or on one field or spot of something (in the app only called notes): each is a small text of its own in the library (props.comment says what it is on), with
 * everything a text has: who wrote it and when, earlier versions, the trash. They stand among the notes,
 * not among the files.
 */

export type Comment = { m: Media; at: CommentSpot; /** as it is written, with its signs */ text: string }
/** A spot in a turned picture as it is seen; `back`: as it is stored. */
function turned(at: CommentSpot, back = false): CommentSpot {
  const m = mediaOf(at.on), turn = m ? turnOf(m) : 0
  if (!turn || at.x === undefined || at.y === undefined) return at
  const { x, y } = turnSpot({ x: at.x, y: at.y, r: 0 }, back ? turnBy(-turn) : turn)
  return { ...at, x, y }
}
const order = (a: CommentSpot, b: CommentSpot) => (a.page ?? 0) - (b.page ?? 0) || (a.start ?? -1) - (b.start ?? -1)
let known: { list: Media[]; by: Map<string, Media[]> } | null = null
/** All comments on something, in the order of their spots, then of time. */
export function commentsOn(on: string, prop?: string, doc?: Y.Doc): Comment[] {
  const { comments } = library()
  if (known?.list !== comments) {
    const by = new Map<string, Media[]>()
    for (const m of comments) by.set(m.props.comment!.on, [...(by.get(m.props.comment!.on) ?? []), m])
    known = { list: comments, by }
  }
  // also those on somebody who was merged into this one
  const merged = doc ? [...known.by.keys()].filter((k) => k !== on && resolveWho(doc, k) === on) : []
  return [on, ...merged].flatMap((k) => known!.by.get(k) ?? [])
    .filter((m) => prop === undefined || (m.props.comment!.prop !== undefined && sameEntry(doc && getThing(doc, m.props.comment!.on), m.props.comment!.prop, prop)))
    .map((m) => ({ m, at: turned(m.props.comment!), text: writtenText(m.id) ?? '' }))
    .sort((a, b) => order(a.at, b.at) || a.m.createdAt - b.m.createdAt)
}
export const COMMENT_FILE = 'Notiz.md'
export const addComment = (user: string, at: CommentSpot, text: string, id?: string) => addText({ id, name: COMMENT_FILE, text: text.trim(), by: user, props: { comment: turned(at, true) } })
export const changeComment = (id: string, text: string) => setText(id, text.trim())
export function removeComment(id: string, user: string) {
  const at = mediaOf(id)?.props.comment
  if (at?.mark) void removeMark(at.on, at.mark)
  patchMedia(id, { by: user, deleted: true })
}
/** Takes the sign of a comment out of a text. */
export async function removeMark(id: string, mark: string) {
  const o = await openText(id), sign = findMark(o.text.toString(), mark)
  if (sign) o.text.delete(sign.index, sign[0].length)
  o.close()
}
