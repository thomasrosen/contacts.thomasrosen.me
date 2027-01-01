import { tr } from '@/i18n'
import { useEffect, useMemo, useReducer } from 'react'
import type * as Y from 'yjs'
import { docTitle } from '@/model/documents'
import { isPicture, isVideo } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { mediaIn, type FactLink } from '@/model/facts'
import { dateName, dateSub, factDate } from '@/model/factDates'
import { factPlace, factPlaceSub, isPlaceId } from '@/model/factPlaces'
import type { Reading } from '@/model/factRead'
import { eventOf, splitWhen } from '@/model/events'
import { whenText } from '@/model/factWhen'
import { parseDateParts } from '@/model/period'
import { currentPhoto, displayName, getThing, initials, kindOf } from '@/model/ops'
import { orgMark, placeInfo, placeTitle } from '@/model/places'
import { cachedPhotoSrc, onPhotosChanged, photoSrc } from '@/model/photos'
import { KIND } from '@/model/schema'
import { signMark } from '@/model/sign'
import { markUrl, placeUrl } from '../markDraw'
import { thingSub } from '../photo/things'

/*
 * How words that are connected look in a fact, with a small picture of whom they mean before them.
 * A shown fact and one that is written in (CodeMirror) use exactly the same, so that nothing moves
 * when it is opened; that is why the pictures are drawn with CSS (.fact-mark in index.css).
 */

/** Written on a screen keyboard, most likely. */
export const touch = () => matchMedia('(pointer: coarse)').matches

/** `thing`: something new of that name, made when it is saved. */
export type MarkLink = FactLink & { thing?: string }
export const isAsked = (l: MarkLink) => !!l.words && !l.thing && (!l.ids.length || l.guess)

/** With a finger one holds a fact for its menu, so nothing stands to the right of the sentence; only in a dialog, where that opens nothing, it does. */
export const notHeld = 'pointer-coarse:[&:not([data-slot=dialog-content]_*)]:hidden'
/** What stands right of the sentence; next to the columns of a wide list it is as wide as in its other lines. */
export const atEndOf = (aside: unknown) => `flex h-6 shrink-0 items-center justify-end gap-1.5 empty:hidden${aside ? ' @min-[44rem]/grid:flex! @min-[44rem]/grid:w-12' : ''}`
/** Of a fact, a note and a text as much is seen in a list, and how much room there is around it. */
export const firstLinesClass = 'line-clamp-4', wordsPad = 'py-2.5'
/** The sentence and everything around the marks, the same while it is written. */
export const factTextClass = 'text-base leading-6 whitespace-break-spaces [overflow-wrap:anywhere] [word-break:break-word] md:text-sm md:leading-6 md:in-data-fact-line:text-base'

export function linksIn(r: Reading): MarkLink[] {
  const out: MarkLink[] = []
  for (const m of r.mentions) {
    if (m.at === undefined || !m.words) continue
    const same = out.find((l) => l.at === m.at)
    if (same) {
      if (m.id) same.ids.push(m.id)
    } else out.push({ words: m.words, at: m.at, ids: m.id ? [m.id] : [], guess: !!m.guess, many: !!m.many, ...(m.thing ? { thing: m.thing } : {}), ...(m.kind ? { kind: m.kind, name: m.name } : {}) })
  }
  return out.sort((a, b) => a.at - b.at)
}

export const nameOf = (doc: Y.Doc, id: string) => {
  const media = mediaIn(id)
  if (media) {
    const m = mediaOf(media)
    return m?.props.title || (!m || isPicture(m) ? tr('common.photo') : isVideo(m) ? tr('common.video') : docTitle(m))
  }
  const date = factDate(doc, id)
  if (date) return dateName(doc, date)
  const place = factPlace(doc, id)
  if (place) return place.name
  const t = getThing(doc, id)
  return t && kindOf(t) === KIND.place ? placeTitle(placeInfo(doc, id, t)) : displayName(t)
}

/** The addresses of their pictures, as far as they are loaded. */
export function usePics(doc: Y.Doc, links: MarkLink[]): (photo: string | undefined) => string | undefined {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const photos = [...new Set(links.flatMap((l) => l.ids.slice(0, 2)).flatMap((id) => currentPhoto(getThing(doc, id)) ?? []))].join('|')
  useEffect(() => {
    let alive = true
    const load = () => {
      for (const p of photos ? photos.split('|') : []) if (!cachedPhotoSrc(p)) void photoSrc(p).then((s) => alive && s && redraw())
    }
    load()
    const off = onPhotosChanged(() => (load(), redraw()))
    return () => {
      alive = false
      off()
    }
  }, [photos])
  return useMemo(() => (p) => (p ? cachedPhotoSrc(p) : undefined), [])
}

export type MarkLook = { className: string; title: string; data: Record<string, string>; style: Record<string, string> }
/** "10.12.1996", "5.2027", "1996": small enough to stand before a word. */
const tiny = (s: string) => {
  const { y, m, d } = parseDateParts(s)
  return [d, m, y].filter(Boolean).join('.') + (d && !y ? '.' : '')
}
/** Words that mean a time look like all others that are connected, with the date itself where people have their picture. Not where it can be read in the words. */
export function lookOfWhen({ start, end }: { start?: string; end?: string }, words: string): MarkLook {
  const from = start || end || '', to = end || from
  const day = /\d/.test(words) ? '' : [...new Set([tiny(from), tiny(to)])].filter(Boolean).join('–')
  return { className: 'fact-mark', title: whenText({ start: from, end: to }), data: day ? { 'data-day': day } : {}, style: {} }
}
/** Words of a text that stand out although the text itself does not say whom they mean: still open, or read by the app. Or the number of a suggestion before a mention (without `look`). */
export type TextMark = { from: number; to: number; words: string; ids: string[]; look?: MarkLook; sign?: string; /** nobody said yet who is meant: a tap asks */ asked?: boolean; many?: boolean; /** a time: the calendar there */ day?: string }

/** What stands orange before the words: the number of the suggestion about them (factNumbers.ts), or a question mark. */
export const signOf = (l: MarkLink, no?: number) => (no ? String(no) : isAsked(l) && !l.ids.length ? '?' : '')

/** The line under the name of anything a fact can be connected with. */
export const subOf = (doc: Y.Doc, id: string) => {
  const d = factDate(doc, id), place = factPlace(doc, id)
  return d ? dateSub(d) : place ? factPlaceSub(place) : thingSub(doc, id)
}
/** What is on a mark: class, pictures (at most two), and what it says when the pointer is on it. */
export function lookOf(doc: Y.Doc, l: MarkLink, pic: ReturnType<typeof usePics>): MarkLook {
  const data: Record<string, string> = {}, style: Record<string, string> = {}
  const faces = l.ids.map((id) => ({ t: getThing(doc, id), place: isPlaceId(id) || kindOf(getThing(doc, id)) === KIND.place })).filter(({ t, place }) => place || kindOf(t) === KIND.person || kindOf(t) === KIND.org).slice(0, 2)
  if (faces.length) {
    data['data-pics'] = String(faces.length)
    faces.forEach(({ t, place }, i) => {
      const key = 'ab'[i]
      if (place) {
        // always its sign, never a photo of it: that it is a place has to be seen at once
        const mark = signMark(doc, t)
        data[`data-${key}`] = ''
        data[`data-${key}k`] = 'place'
        style[`--${key}`] = placeUrl(mark, false)
        style[`--${key}-dark`] = placeUrl(mark, true)
        return
      }
      const src = pic(currentPhoto(t)), org = kindOf(t) === KIND.org
      const mark = !src && org ? orgMark(t) : ''
      const drawn = mark && markUrl(mark, '#6b7280')
      data[`data-${key}`] = src || drawn ? '' : mark || initials(t)
      if (src || drawn) style[`--${key}`] = src ? `url("${src}")` : drawn
      if (org) data[`data-${key}k`] = mark && !drawn ? 'mark' : 'org'
    })
  }
  const names = l.ids.map((id) => nameOf(doc, id)).join(', ')
  const date = l.ids.length === 1 ? factDate(doc, l.ids[0]) : undefined
  if (date) return { ...lookOfWhen(date, l.words), title: date.label ? `${names}, ${whenText(date)}` : names }
  const t = l.ids.length === 1 && !l.guess ? getThing(doc, l.ids[0]) : undefined
  if (t && kindOf(t) === KIND.event) return { ...lookOfWhen({ start: splitWhen(eventOf(l.ids[0], t).start).date }, l.words), title: names }
  return { className: `fact-mark${isAsked(l) ? ' fact-open' : ''}`, title: !l.ids.length ? (l.thing ?? (l.many ? tr('factMarks.who-are-they') : tr('common.who-is-this'))) : l.guess ? `${names}?` : names, data, style }
}
