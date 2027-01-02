import { tr } from '../i18n'
import type * as Y from 'yjs'
import type { GuideKind } from './guide'
import { isDocument, isVideo, sameSpot, type AutoLabel, type Circle, type Media, type MediaPatch } from './media'
import { orgCategories, type LabelFor, type OrgCategory } from './places'
import { COLOR_NAMES, colorNames } from './photoColors'
import { isShot } from './screenshots'
import { fold } from './text'
import { textsOf } from './words'

/*
 * The labels of photos, videos and files. Which there are is one list for everything (places.ts); here is
 * which of them an entry has, and who said so:
 *
 * - `labels`:    given by hand
 * - `auto`:      found by a device or an AI, with its name; looking again replaces what devices found
 * - `labelsOff`: taken off by hand, so nothing finds them again
 * - of the heads and colours known of a picture, and of its name and size, they are worked out right here, so that they stay right
 *   when somebody marks another head
 * - a head only a device found counts for nothing where the picture has nobody on it (animals, dolls)
 */

/** Who found a label, in one word: a name of a model, or this for plain arithmetic. */
export const ALGORITHM = 'algorithm'
export const MODELS = { look: 'ViTamin-S', heads: 'BlazeFace', text: 'PP-OCRv6', paper: 'DocAligner' } as const
/** What this app finds itself is replaced when it looks again; what others said stays. */
const OWN: string[] = [ALGORITHM, ...Object.values(MODELS)]

/** The labels the app gives by itself: their ids are fixed (DEFAULTS in places.ts). */
export type AutoKey = 'inside' | 'outside' | 'day' | 'night' | 'nature' | 'city' | 'people' | 'portrait' | 'group' | 'document' | 'receipt' | 'purchase' | 'poster' | 'screenshot' | 'voicemail'
export const labelId = (key: string) => `org-category-${key}`

/** Main colours are labels too, up to five of each picture. */
export const COLOR_LABELS: ReadonlySet<string> = new Set(COLOR_NAMES.map(labelId))
/** Half of all photos have them: they say nothing about what belongs together. */
export const DULL: ReadonlySet<string> = new Set([...COLOR_LABELS, ...(['inside', 'outside', 'day', 'night', 'city', 'people', 'portrait', 'group'] satisfies AutoKey[]).map(labelId)])

/** No stack is called after these. */
export const NAMELESS: ReadonlySet<string> = new Set([...COLOR_LABELS, ...(['inside', 'outside', 'day', 'night'] satisfies AutoKey[]).map(labelId)])
/** What the app sees by itself on many pictures: said last. */
export const PLAIN_LABELS: ReadonlySet<string> = new Set([...DULL, ...(['nature', 'document', 'screenshot'] satisfies AutoKey[]).map(labelId)])

export type LabelOn = OrgCategory & { /** '' by hand, else who found it */ by: string }

/** So many heads make a group. */
const MANY = 3
/** One head this wide, measured by the shorter side of the picture, makes a portrait. */
const LARGE = 0.22
function byHeads(m: Media): AutoKey[] {
  const named = m.links.flatMap((l) => (l.shape?.t === 'circle' ? [l.shape] : []))
  const heads: Circle[] = [...named, ...(m.props.seen?.nobody ? [] : (m.props.faces ?? [])).filter((f) => !f.off && !named.some((s) => sameSpot(s, f, m)))]
  if (!heads.length) return []
  // a video shows everybody at another time
  if (isVideo(m)) return ['people']
  const w = m.w ?? 1, h = m.h ?? 1
  return ['people', ...(heads.length >= MANY ? ['group' as const] : heads.length === 1 && ((heads[0].r / 100) * w * 2) / Math.min(w, h) >= LARGE ? ['portrait' as const] : [])]
}

export const mediaUse = (m: Pick<Media, 'name' | 'mime'>): LabelFor => (isDocument(m) ? 'file' : 'media')

/** What is said about it, whatever labels there are: the ids, with who found each ('' by hand). */
export function labelIds(m: Media): Map<string, string> {
  const { labels = [], auto = [], labelsOff = [], colors = [] } = m.props, by = new Map<string, string>()
  const found: AutoLabel[] = [...auto, ...byHeads(m).map((k) => ({ id: labelId(k), by: MODELS.heads })), ...(isShot(m) ? [{ id: labelId('screenshot'), by: ALGORITHM }] : []), ...colorNames(colors).map((k) => ({ id: labelId(k), by: ALGORITHM }))]
  for (const a of found) if (!labelsOff.includes(a.id) && !by.has(a.id)) by.set(a.id, a.by)
  for (const id of labels) by.set(id, '')
  return by
}

/** What it is by its labels; `by`: the labels that say so (guideLabels in places.ts). */
export function guideLabel(m: Media, by: ReadonlyMap<string, GuideKind>): GuideKind | undefined {
  const { labels = [], auto = [] } = m.props
  if (!labels.length && !auto.length) return undefined
  const all = [...labelIds(m).keys()].map((id) => by.get(id))
  return (['recipe', 'howto'] as const).find((k) => all.includes(k))
}

const kept = new WeakMap<Media, { all: OrgCategory[]; on: LabelOn[] }>()
/** The labels of a photo, video or file, in the order of the list. What nobody gave by hand has to be meant for such things. */
export function labelsOn(doc: Y.Doc, m: Media): LabelOn[] {
  const all = orgCategories(doc), before = kept.get(m)
  if (before?.all === all) return before.on
  const by = labelIds(m), use = mediaUse(m)
  const on = all.flatMap((c) => (by.has(c.id) && (by.get(c.id) === '' || c.uses.includes(use)) ? [{ ...c, by: by.get(c.id)! }] : []))
  kept.set(m, { all, on })
  return on
}

/** Gives a label: by hand, or as found by an AI with that name. */
export function labelPatch(m: Media, user: string, id: string, by = ''): MediaPatch {
  const { labels = [], auto = [], labelsOff = [] } = m.props
  if (by) return { by: user, props: { auto: [...auto.filter((a) => a.id !== id), { id, by }] } }
  return { by: user, props: { labels: [...new Set([...labels, id])], ...(labelsOff.includes(id) ? { labelsOff: labelsOff.filter((x) => x !== id) } : {}) } }
}
/** Takes one off, for good: it does not come back when the picture is looked at again. */
export function unlabelPatch(m: Media, user: string, id: string): MediaPatch {
  const { labels = [], labelsOff = [] } = m.props
  return { by: user, props: { ...(labels.includes(id) ? { labels: labels.filter((x) => x !== id) } : {}), labelsOff: [...new Set([...labelsOff, id])] } }
}
/** What a device found now, instead of what devices found before; that something was bought there is known from its booking. */
export const foundLabels = (m: Media, found: { key: AutoKey; by: string }[]): AutoLabel[] => [...(m.props.auto ?? []).filter((a) => !OWN.includes(a.by) || a.id === labelId('purchase')), ...found.map(({ key, by }) => ({ id: labelId(key), by }))]

/** How many of these have each label. */
export function labelCounts(doc: Y.Doc, list: Media[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of list) for (const l of labelsOn(doc, m)) out.set(l.id, (out.get(l.id) ?? 0) + 1)
  return out
}

/** What every receipt says. */
const SUMS = /\b(summe|gesamt(betrag)?|zu zahlen|total|mwst|ust|bar|girocard|visa|kasse|vat|amount due)\b/, PRICES = /\d+[.,]\d\d\b/g
/** `text`: folded (text.ts). */
export const isReceipt = (text: string) => SUMS.test(text) && (text.match(PRICES)?.length ?? 0) > 2

// ---------------------------------------------------------------- words

/** Other words for labels the app came with, separated by commas. */
const ALSO: Record<string, string[]> = Object.fromEntries(
  Object.entries({ inside: tr('labelWords.inside'), outside: tr('labelWords.outside'), people: tr('labelWords.people'), portrait: tr('labelWords.portrait'), group: tr('labelWords.group'), receipt: tr('labelWords.receipt'), poster: tr('labelWords.poster'), screenshot: tr('labelWords.screenshot'), voicemail: tr('labelWords.voicemail'), recipe: tr('labelWords.recipe'), howto: tr('labelWords.howto'), diary: tr('labelWords.diary'), purple: tr('labelWords.purple'), pink: tr('labelWords.pink'), grey: tr('labelWords.grey') }).map(([key, words]) => [labelId(key), words.split(', ')]),
)

/** Everything a label is found by. */
export const labelWords = (doc: Y.Doc, l: OrgCategory) => [...Object.values(textsOf(doc, l.name)), ...(ALSO[l.id] ?? [])].flatMap((x) => [fold(x), ...fold(x).split(/[^\p{L}\p{N}]+/u)]).filter(Boolean)
