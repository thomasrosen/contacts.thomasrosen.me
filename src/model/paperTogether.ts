import { distance, type LngLat } from './geoData'
import { isPicture, isSvg, turnOf, type Media } from './media'
import { bringMedia, library, mediaOf, patchMedia } from './mediaStore'
import { strong } from './mediaMend'
import { hasText, loadTexts } from './mediaText'
import { line, maybe, paperOpen, small, wholeOf, wholeSrc, worker } from './paper'
import type { Page } from './paperWords'
import { linesOn } from './photoLook'
import { parseGeo } from './places'
import { minuteOf } from './stacks'

/*
 * Finds photos that show parts of the same sheet of paper, like a receipt too long for one, and keeps with each
 * which part it is (`props.piece`). The photos stay as they are; the whole sheet is drawn where it is looked at (paper.ts).
 *
 * Only photos that were taken soon after each other are compared, or that came in together where nobody knows
 * when they were taken. First what was read in them (paperWords.ts), which takes no time, then the pictures of those left
 * (paperJoin.ts). A photo is asked about once; one that comes later looks for those already there.
 */

/** Counts up when photos should be compared once more; what somebody put together or took apart stays. */
export const PIECE_VERSION = 1

/** Minutes between two photos of one sheet, */
const SOON = 15
/** and metres, if it is known where they were taken. */
const AWAY = 300
/** So many photos are put together at most, and so many compared by their words. */
const most = () => (strong() ? 14 : 8), MANY = 60

/** It may show a part of a sheet: one was found in it, or a lot is written in it. What was not read yet has no say. */
const able = (m: Media) => isPicture(m) && !isSvg(m) && m.ready && !m.deletedAt && !m.props.pieceOff && !m.props.paperOff && !!hasText(m.id) && !paperOpen(m) && (!!m.props.paper || (!!m.props.paperBy && maybe(m)))

type At = { m: Media; taken?: number; came: number; geo?: LngLat }
/** An entry is another object whenever it changed. */
const known = new WeakMap<Media, At>()
function atOf(m: Media): At {
  let at = known.get(m)
  if (!at) known.set(m, (at = { m, taken: minuteOf(m), came: m.createdAt / 60_000, geo: m.props.geo ? parseGeo(m.props.geo) : undefined }))
  return at
}
const between = (a: At, b: At) => Math.abs(a.taken !== undefined && b.taken !== undefined ? a.taken - b.taken : a.came - b.came)
const close = (a: At, b: At) => between(a, b) <= SOON && (!a.geo || !b.geo || distance(a.geo, b.geo) < AWAY)
/** Finds what is close to a photo without going through all of them each time. */
function nearby(all: Media[]): (m: Media) => At[] {
  const slots = new Map<string, At[]>(), put = (key: string, at: At) => (slots.get(key) ?? slots.set(key, []).get(key)!).push(at), slot = (t: number) => Math.floor(t / SOON)
  for (const at of all.map(atOf)) {
    put(`c${slot(at.came)}`, at)
    put(at.taken === undefined ? `n${slot(at.came)}` : `t${slot(at.taken)}`, at)
  }
  return (m) => {
    const me = atOf(m), keys = me.taken === undefined ? [['c', me.came] as const] : [['t', me.taken] as const, ['n', me.came] as const]
    return keys.flatMap(([k, t]) => [-1, 0, 1].flatMap((d) => slots.get(`${k}${slot(t) + d}`) ?? [])).filter((x) => x.m.id !== m.id && close(me, x))
  }
}
/** Those a photo is compared with, the closest first. */
const around = (m: Media, all: Media[]): Media[] => nearby(all)(m).filter((x) => able(x.m)).sort((a, b) => between(a, atOf(m)) - between(b, atOf(m))).slice(0, MANY).map((x) => x.m)

/** Photos nobody compared with those near them yet; `waiting`: also those whose turn is only once others were looked at. Only such with a sheet of paper in them, or beside one: what is too close or not sharp has no edges. */
export function piecesOpen(all: Media[], waiting = false): Media[] {
  const todo = all.filter((m) => m.props.pieceWith || ((m.props.pieceBy ?? 0) < PIECE_VERSION && !!m.props.paperBy && !m.props.pieceOff && !m.props.paperOff))
  if (!todo.length) return []
  const near = nearby(all)
  return todo.filter((m) => {
    if (m.props.pieceWith) return true
    const others = near(m)
    // those that came with it are still being looked at: then all of them at once
    const open = others.some((x) => paperOpen(x.m))
    if (waiting && open) return able(m)
    return !open && others.some((x) => m.props.paper || x.m.props.paper) && able(m) && others.some((x) => able(x.m))
  })
}
/** Whether it is still to be compared with others. Once neither this nor `paperOpen` is true, the sheet of a photo is ready. */
export const pieceOpen = (m: Media) => !!m.props.pieceWith || ((m.props.pieceBy ?? 0) < PIECE_VERSION && !!m.props.paper && piecesOpen(library().live, true).some((x) => x.id === m.id))

const pageOf = (m: Media): Page => ({ lines: linesOn(m).map(({ text, at, tilt }) => ({ text, at, tilt })), ratio: m.w && m.h ? m.w / m.h : 1, paper: m.props.paper })
/** All that were put together before, by somebody: that stays. */
const byHand = (m: Media) => (m.props.piece && !m.props.piece.auto ? m.props.piece.all : [])

/** Puts these together; `hand`: those somebody said belong together. Which ones now are one sheet with the first one. */
async function join(all: Media[], by: string, hand: string[] = []): Promise<string[] | undefined> {
  const said = (a: Media, b: Media) => (hand.includes(a.id) && hand.includes(b.id)) || (byHand(a).includes(b.id) && byHand(b).includes(a.id))
  const pairs = all.flatMap((a, i) => all.flatMap((b, j): [number, number][] => (i < j && said(a, b) ? [[i, j]] : [])))
  const joined = await line.add(all[0].id, async () => {
    const pictures: ImageBitmap[] = []
    for (const m of all) {
      const picture = await small(m)
      if (!picture) return pictures.forEach((p) => p.close()), undefined
      pictures.push(picture)
    }
    return (await worker.ask({ want: 'join', pages: all.map(pageOf), pictures, hand: pairs }, pictures)).joined
  })
  if (!joined) return undefined
  const mine = joined.find((j) => j.of.includes(0)), ids = mine?.of.map((i) => all[i].id) ?? []
  const now = all.map((m) => mediaOf(m.id) ?? m)
  // changed in the meantime: then once more
  if (now.some((m, i) => turnOf(m) !== turnOf(all[i]) || (ids.includes(m.id) && m.props.pieceOff && !hand.includes(m.id)))) return undefined
  const auto = !mine || !mine.of.some((i) => hand.includes(all[i].id) || byHand(all[i]).length)
  // always in the same order: the first one stands for all of them
  const first = (a: string, b: string) => mediaOf(a)!.createdAt - mediaOf(b)!.createdAt || (a < b ? -1 : 1)
  ids.sort(first)
  mine?.of.forEach((i, n) => patchMedia(all[i].id, { by, props: { pieceBy: PIECE_VERSION, piece: { all: ids, ...mine.pieces[n], ...(auto ? { auto } : {}) }, ...(hand.length ? { pieceOff: null, pieceWith: null } : {}) } }, !hand.length))
  return ids
}

/** Looks for other photos of the sheet on this one. False: that can't be told now. */
export async function placePiece(m: Media, by: string): Promise<boolean> {
  try {
    await loadTexts()
    const wish = m.props.pieceWith
    if (wish) {
      const ids = await joinPapers([m.id, ...wish], by)
      if (ids === undefined) return false
      if (mediaOf(m.id)?.props.pieceWith) patchMedia(m.id, { by, props: { pieceWith: null } })
      return true
    }
    // from one to the next: the end of a long receipt has nothing in common with its beginning
    const all = around(m, library().live), found = [m], left = new Set(all)
    for (const one of found) {
      if (!left.size || found.length >= most()) break
      const others = [...left], { like = [] } = await worker.ask({ want: 'like', page: pageOf(one), others: others.map(pageOf) })
      for (const x of [...like.map((i) => others[i]), ...others.filter((o) => one.props.piece?.all.includes(o.id))]) if (left.delete(x)) found.push(x)
    }
    const some = found.slice(0, most()), ids = some.length > 1 ? await join(some, by) : []
    if (!ids) return false
    // it was part of one, and is not any more
    if (!ids.includes(m.id)) patchMedia(m.id, { by, props: { pieceBy: PIECE_VERSION, ...(m.props.piece?.auto ? { piece: null } : {}) } }, true)
    // ready before somebody opens it
    else if (strong()) { const whole = wholeOf(mediaOf(m.id)!); if (whole) void wholeSrc(whole).catch(() => null) }
    return true
  } catch (err) {
    console.error('piece', err)
    return false
  }
}

/** Somebody says that these photos show one sheet. Which of them do now: none, when nothing is the same in them; undefined: not now. */
export async function joinPapers(ids: string[], by: string): Promise<string[] | undefined> {
  await bringMedia(ids)
  const some = [...new Set(ids.flatMap((id) => [id, ...(mediaOf(id)?.props.piece?.all ?? [])]))].flatMap((id) => mediaOf(id) ?? []).filter((m) => isPicture(m) && !m.deletedAt)
  return some.length > 1 ? join(some, by, some.map((m) => m.id)) : []
}
/** Each of them stands for itself again, and they are not put together by themselves any more. */
export function partPapers(m: Media, by: string) {
  for (const id of m.props.piece?.all ?? [m.id]) if (mediaOf(id)) patchMedia(id, { by, props: { piece: null, pieceOff: true, pieceWith: null, pieceBy: PIECE_VERSION } })
}
