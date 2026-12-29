import type { LngLat } from './geoData'
import type { DocKind, Media } from './media'
import { fold } from './text'

/*
 * What the stacks of the gallery (piles.ts) are made of, and what the photos and files in one have in
 * common: the names of stacks (pileNames.ts) come from there, and stacks by what belongs together
 * (pileMatch.ts).
 *
 * All that is known of an entry is a list of tags:
 *
 * - `on:`    who or what is on it, or mentioned in it
 * - `by:`    who made it
 * - `label:` a label it has
 * - `file:`  the file it belongs to: a recipe with it, a recording it is the transcript of
 * - `title:`, `word:` its title, and the words in it
 * - `near:`, `cell:`, only for what belongs together: where it was taken, within a few houses and a town
 */

/** As what files are told apart: `docKind`, and screenshots, which are no photos. */
export type PileType = DocKind | 'shot'
/** What is known of a photo or file. `day`: the day it was taken is known. */
export type Taken = { id: string; at: number; day: boolean; spot?: LngLat; type?: PileType; tags?: string[]; title?: string }

/** Photos that are nearly the same, or a single one. The first one's time counts. `tags`: as numbers (`Names`). */
export type Unit = { ids: string[]; at: number; day: boolean; spot?: LngLat; type: PileType; tags: number[]; title: string }
/** Each tag has a number: there are many more photos than tags. */
export class Names {
  readonly all: string[] = []
  private known = new Map<string, number>()
  /** `key`: what makes it the same as another one */
  of(tag: string, key = tag): number {
    let n = this.known.get(key)
    if (n === undefined) {
      this.known.set(key, (n = this.all.length))
      this.all.push(tag)
    }
    return n
  }
}

// ---------------------------------------------------------------- titles

/** Names cameras, phones and apps give by themselves; they say nothing about what is on it. */
const GIVEN = /^(img|dscf?|dscn|pxl|mvi|vid|mov|gopr|gx|dji|p|photo|image|foto|bild|video|audio|scan|file|datei|document|dokument|unbenannt|untitled|whatsapp|signal|telegram|screen[\s_-]?shot|bildschirmfoto|bildschirmaufnahme|screen[\s_-]?recording|aufnahme|recording|neue aufnahme|new recording|fullsizerender|unnamed|download)(?![a-zäöüß])/i
/** What it is called, when somebody gave it a name; '' when a camera did. */
export function telling(m: Pick<Media, 'name' | 'props'>): string {
  const title = m.props.title?.trim()
  if (title) return title
  const name = m.name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/_/g, ' ').trim()
  // "a3f81c…", "IMG_1234", "20240503-101500"
  return GIVEN.test(name) || !/\p{L}{3}/u.test(name) || /^[\da-f-]{12,}$/i.test(name) ? '' : name
}
/** Without the number or date at its start or end, which only tells it apart from others like it. */
const stem = (title: string) => title.replace(/^\d{4}[\d\s_.:–-]*(?=\p{L})/u, '').replace(/[\s_.,#(–-]*\d[\d\s_.:–)-]*$/u, '').trim() || title
const PLAIN = new Set('aber alle auch beim dann dein dem den der des die das ein eine einem einen einer für fur from hier ihre into kopie copy mein meine mit nach nicht noch oder ohne sein sind the this that und unser unsere vom von vor war with zum zur your and uber über about'.split(' '))
export const wordsIn = (title: string) => (title.match(/\p{L}[\p{L}\p{M}]{2,}/gu) ?? []).filter((w) => !PLAIN.has(w.toLowerCase()))

// ---------------------------------------------------------------- the photos

/** `series`: those that are nearly the same, or belong together like a recording and its transcript. */
export function unitsOf(photos: Taken[], series: string[][], names: Names): Unit[] {
  const by = new Map(photos.map((p) => [p.id, p])), used = new Set<string>(), out: Unit[] = []
  const add = (all: Taken[]) => {
    // copies often say when they were saved: the earliest is the right one
    if (all.length > 1) all.sort((a, b) => Number(b.day) - Number(a.day) || a.at - b.at || (a.id < b.id ? -1 : 1))
    const tags = new Set<number>()
    for (const p of all) {
      for (const t of p.tags ?? []) tags.add(names.of(t))
      if (!p.title) continue
      tags.add(names.of(`title:${stem(p.title)}`, `title:${fold(stem(p.title))}`))
      for (const w of wordsIn(p.title)) tags.add(names.of(`word:${w}`, `word:${fold(w)}`))
    }
    out.push({ ids: all.map((p) => p.id), at: all[0].at, day: all[0].day, spot: all.find((p) => p.spot)?.spot, type: all[0].type ?? 'image', tags: [...tags], title: all.find((p) => p.title)?.title ?? '' })
  }
  for (const s of series) {
    const all = s.flatMap((id) => (used.has(id) ? [] : (by.get(id) ?? [])))
    for (const p of all) used.add(p.id)
    if (all.length) add(all)
  }
  for (const p of photos) if (!used.has(p.id)) add([p])
  return out.sort((a, b) => a.at - b.at || (a.ids[0] < b.ids[0] ? -1 : 1))
}
// ---------------------------------------------------------------- where

/** A net over the world with meshes of about `km`. */
type Net = { km: number; cells: Map<number, { n: number; spot: LngLat }> }
const ROW = 100_003
export const cellOf = ([lng, lat]: LngLat, km: number) => Math.round((lat * 111) / km) * ROW + Math.round((lng * 70) / km)
/** How many in this mesh and those around it. */
function around({ cells }: Net, cell: number) {
  let n = 0
  for (const row of [-ROW, 0, ROW]) for (const col of [-1, 0, 1]) n += cells.get(cell + row + col)?.n ?? 0
  return n
}
const netOf = (units: Unit[], km: number): Net => {
  const cells: Net['cells'] = new Map()
  for (const { spot } of units) {
    if (!spot) continue
    const key = cellOf(spot, km), c = cells.get(key)
    if (c) c.n++
    else cells.set(key, { n: 1, spot })
  }
  return { km, cells }
}
/** Where most were taken, then where most of the others, up to so many. */
function most(net: Net, many: number) {
  const out: { cell: number; n: number; spot: LngLat }[] = []
  for (const [cell, { spot }] of [...net.cells].sort((a, b) => b[1].n - a[1].n)) {
    if (out.length === many) break
    if (!out.some((o) => [-ROW, 0, ROW].some((r) => Math.abs(cell - o.cell - r) <= 1))) out.push({ cell, n: around(net, cell), spot })
  }
  return out
}

// ---------------------------------------------------------------- what they have in common

/** How often each tag and each place is there. */
export type Counts = { n: number; tags: Map<number, number>; near: Net; town: Net; /** all different titles, as long as there are few */ titles: Set<string> }
export function countsOf(units: Unit[]): Counts {
  const tags = new Map<number, number>(), titles = new Set<string>()
  for (const u of units) {
    for (const t of u.tags) tags.set(t, (tags.get(t) ?? 0) + 1)
    if (u.title && titles.size < 3) titles.add(u.title)
  }
  return { n: units.length, tags, near: netOf(units, 0.3), town: netOf(units, 10), titles }
}
/** What most of them have in common, and how many of 100 do. `spot:` and `town:` say where most were taken ("lng,lat"). */
export type About = [tag: string, share: number][]
/** At least so many have to have it, and that much more often than those around them: what all have says nothing about these. */
const HALF = 0.5, MORE = 1.25, TOWN = 3, FEW = 12, KEPT = 10
const coords = (at: LngLat) => at.map((x) => Math.round(x * 1e4) / 1e4).join(',')

/** `within`: the bigger stack around them. `trip`: several towns count. */
export function aboutOf(c: Counts, within: Counts, names: Names, trip: boolean): About {
  const out: About = [], pct = (x: number) => Math.round(x * 100)
  const more = (share: number, others: number, by: number) => share >= (others / within.n) * by
  for (const [t, n] of c.tags) {
    const share = n / c.n, tag = names.all[t]
    if (n >= 2 && share >= HALF && !/^(by|near|cell):/.test(tag) && more(share, within.tags.get(t) ?? n, MORE)) out.push([tag, pct(share)])
  }
  // of a few taken in one go the only title that was given fits all; the same one is said as it was written
  if (c.titles.size === 1 && (c.n <= FEW || out.some(([t]) => t.startsWith('title:'))) && within.n > c.n) {
    const rest = out.filter(([t]) => !t.startsWith('title:') && !t.startsWith('word:'))
    out.splice(0, out.length, [`title:${[...c.titles][0]}`, 100], ...rest)
  }
  let spotted = 0
  for (const { n } of c.town.cells.values()) spotted += n
  for (const [kind, net, all, by] of [['spot', c.near, within.near, MORE], ['town', c.town, within.town, TOWN]] as const)
    for (const { cell, n, spot } of most(net, trip && kind === 'town' ? 3 : 1)) {
      const share = n / spotted
      if (n >= 2 && spotted * 3 >= c.n && share >= (trip && kind === 'town' ? 0.2 : HALF) && more(n / c.n, around(all, cell), by)) out.push([`${kind}:${coords(spot)}`, pct(share)])
    }
  return out.sort((a, b) => b[1] - a[1]).slice(0, KEPT)
}
/** Where most of them were taken. */
export const mainSpot = (c: Counts): LngLat | undefined => most(c.near, 1)[0]?.spot
