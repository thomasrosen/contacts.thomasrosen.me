import type * as Y from 'yjs'
import { luminance, mix } from './colors'
import { markOf, readMark } from './mark'
import { hasPicture } from './media'
import { mediaWith } from './mediaStore'
import { currentPhoto, getThing, initials, kindOf } from './ops'
import { addressesAt, categoriesOf, orgOf, whereIs } from './places'
import { KIND, type YProp, type YThing } from './schema'

/*
 * The sign of a place or an organisation, the same everywhere: a round one for a place, a square one for an
 * organisation, in the colour of its category as a gradient, with its symbol or its picture on it. On the map it is
 * small, and a needle with its point at the spot once it is chosen; where a place stands without a map it is always
 * the needle. Drawn by components/signDraw.ts (map, graph) and components/PlaceSign.tsx.
 */

export type Sign = {
  org: boolean
  /** symbol and colour (mark.ts); '' for nothing in particular */
  mark: string
  /** of an organisation without a symbol */
  initials?: string
  /** the profile picture (photos.ts) */
  photo?: string
  /** a photo of the library that shows the place */
  media?: string
}

/** Symbol and colour of what it is now, else of what it was: also a colour that has no symbol. */
export function signMark(doc: Y.Doc, t: YThing | undefined): string {
  const marks = categoriesOf(doc, t).map((c) => c.mark), first = marks.find((m) => readMark(m).icon || readMark(m).emoji)
  if (!first) return marks.find(Boolean) ?? ''
  const { icon, color, emoji } = readMark(first)
  return emoji || markOf(icon, color || (marks.map((m) => readMark(m).color).find(Boolean) ?? ''))
}

/** What a place is shown with: its own, else that of the organisations there, if they all have the same. */
export function placeMark(doc: Y.Doc, t: YThing | undefined, orgs: (YThing | undefined)[]): string {
  const marks = [...new Set(orgs.map((o) => signMark(doc, o)).filter(Boolean))]
  return (t && signMark(doc, t)) || (marks.length === 1 ? marks[0] : '')
}
/** The same for the place an address means: the organisation somebody picked comes first. */
export function addressMark(doc: Y.Doc, prop: YProp): string {
  const { parts, place } = whereIs(doc, prop), org = orgOf(doc, prop)
  return (org && signMark(doc, getThing(doc, org))) || placeMark(doc, place?.t, addressesAt(doc, { id: place?.id, parts }).flatMap((e) => (kindOf(e.t) === KIND.org ? [e.t] : [])))
}

/** The newest photo that shows the place and nobody on it; only of those that are here already. */
export const placePicture = (doc: Y.Doc, id: string) =>
  mediaWith(doc, id, true)
    .filter((m) => m.ready && hasPicture(m) && !m.props.sheet && m.links.every((l) => kindOf(getThing(doc, l.thing)) !== KIND.person))
    .reduce<{ id: string; at: number } | undefined>((a, m) => (a && a.at >= m.createdAt ? a : { id: m.id, at: m.createdAt }), undefined)?.id

export function signOf(doc: Y.Doc, id: string, t = getThing(doc, id)): Sign {
  const photo = currentPhoto(t), mark = signMark(doc, t)
  return kindOf(t) === KIND.org ? { org: true, mark, photo, initials: initials(t) } : { org: false, mark, photo, media: photo ? undefined : placePicture(doc, id) }
}

// ---------------------------------------------------------------- its colours

/** `ink`: the symbol on it; `text`: its name on the map; `rim`: the edge around it, that sets it off from the map. */
export type Shades = { top: string; bottom: string; ink: string; text: string; rim: string }

/** The slate of organisations and places without a colour. */
const PLAIN = '#64748b'
const WHITE = '#ffffff', BLACK = '#000000'
/** Mixes `to` in, bit by bit, until it is light or dark enough. */
function until(color: string, to: string, enough: (light: number) => boolean) {
  for (let part = 0; part < 1; part += 0.05) {
    const c = mix(color, to, part)
    if (enough(luminance(c))) return c
  }
  return to
}

const known = new Map<string, Shades>()
/** Like Apple's: in light mode a white symbol and edge, in dark mode dark ones on a brighter colour. */
export function shadesOf(mark: string, dark: boolean): Shades {
  const own = readMark(mark).color || PLAIN, key = `${own}${dark}`
  let s = known.get(key)
  if (!s) {
    if (dark) {
      const base = until(own, WHITE, (l) => l >= 0.22)
      s = { top: mix(base, WHITE, 0.24), bottom: mix(base, BLACK, 0.06), ink: mix(base, BLACK, 0.86), text: until(mix(base, WHITE, 0.2), WHITE, (l) => l >= 0.45), rim: '#24262c' }
    } else {
      const base = until(own, BLACK, (l) => l <= 0.75)
      s = { top: mix(base, WHITE, 0.2), bottom: mix(base, BLACK, 0.1), ink: luminance(base) > 0.48 ? mix(base, BLACK, 0.78) : WHITE, text: until(own, BLACK, (l) => l <= 0.15), rim: WHITE }
    }
    known.set(key, s)
  }
  return s
}

/** The same for a style sheet, for both modes (`place-sign` in index.css takes the right ones). */
export function shadeVars(mark: string): Record<string, string> {
  const light = shadesOf(mark, false), dark = shadesOf(mark, true)
  return { '--light-top': light.top, '--light-bottom': light.bottom, '--light-ink': light.ink, '--dark-top': dark.top, '--dark-bottom': dark.bottom, '--dark-ink': dark.ink }
}

// ---------------------------------------------------------------- its shape

/** How far the point of the needle is below its head, whose side is 1. */
export const POINT = 0.17
/** The round corners of an organisation. */
export const CORNER = 0.26

const n = (x: number) => Number(x.toFixed(4))
/**
 * The outline of the needle, as a path: a head with the side 1 and its middle at 0, 0, that runs out into a short
 * round point below. `k`: how large.
 */
export function needlePath(org: boolean, k = 1): string {
  const tip = 0.5 + POINT, p = (x: number, y: number) => `${n(x * k)} ${n(y * k)}`
  // the hollow curve of one side, from the head to the tip; mirrored for the other one
  const end = (side: 1 | -1) => ({ near: p(side * 0.02, tip - 0.012), low: p(side * 0.045, tip - 0.055) })
  const r = end(1), l = end(-1), point = `${r.near}Q${p(0, tip + 0.004)} ${l.near}`
  if (org) {
    // the square softly runs out into the point: its bottom hangs a little (`slope`), as with the round one
    const c = CORNER + 0.04, x = 0.2, y = 0.498, slope = 0.18, on = 0.11, back = 0.18, round = 0.5 - c * 0.3925, arc = `A${n(c * k)} ${n(c * k)} 0 0 1`
    const down = (side: 1 | -1) => ({ start: p(side * 0.5, 0.5 - c), corner: p(side * 0.5, round), before: p(side * (x + back), y - back * slope), at: p(side * x, y), after: p(side * (x - on), y + on * slope) })
    const a = down(1), b = down(-1)
    return `M${a.start}C${a.corner} ${a.before} ${a.at}C${a.after} ${r.low} ${point}C${l.low} ${b.after} ${b.at}C${b.before} ${b.corner} ${b.start}L${p(-0.5, c - 0.5)}${arc} ${p(c - 0.5, -0.5)}L${p(0.5 - c, -0.5)}${arc} ${p(0.5, c - 0.5)}Z`
  }
  // it leaves the circle along its edge, so there is no corner
  const a = 0.4, x = Math.sin(a) / 2, y = Math.cos(a) / 2, on = 0.11
  return `M${p(x, y)}C${p(x - on * Math.cos(a), y + on * Math.sin(a))} ${r.low} ${point}C${l.low} ${p(on * Math.cos(a) - x, y + on * Math.sin(a))} ${p(-x, y)}A${n(k / 2)} ${n(k / 2)} 0 1 1 ${p(x, y)}Z`
}
