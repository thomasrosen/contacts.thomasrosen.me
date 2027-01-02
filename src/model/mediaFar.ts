import type { LngLat } from './geoData'
import { hasPicture, type Media } from './media'
import type { Like } from './photoAlike'
import type { Pile, Scope, Span, Taken } from './piles'
import type { Pictured } from './stacks'

/*
 * What a page asks its server for when there are more photos than it holds in memory
 * (src/server/mediaFind.ts answers, mediaStore.ts asks).
 */

/** The most entries in one answer. */
export const FAR = 5000
/** So many values stand for one photo in a slim list: id, time, width, height, whether it has previews. */
export const SLIM = 5
/** With `spots` these follow: how many it is connected with, longitude, latitude. */
export const SPOT = 3

/** Always on every page, because it is needed all the time or there are few of them: documents, notes, pictures of maps, receipts. */
export const stays = (m: Media) => !hasPicture(m) || !!m.props.sheet || !!m.props.booking || !!m.props.comment || !!m.props.fact

/** All of it has to be true. */
export type Find = {
  /** one of each list */
  tags?: string[][]
  without?: string[]
  ids?: string[]
  /** when it was taken (or added) */
  from?: number
  to?: number
  /** in one of these stretches of time */
  ranges?: [number, number][]
  /** only those that say when they were taken */
  dated?: boolean
  /** west, south, east, north */
  box?: [number, number, number, number]
  words?: string[]
  /** only those that say where they were taken, a slim list also where */
  spots?: boolean
  /** those in the trash instead (with `ids`: left out, both) */
  trash?: boolean
  /** goes on after this one (`next` of the answer before) */
  before?: [number, string]
  limit?: number
  /** also how many there are in all */
  count?: boolean
}
export type Found = { entries: Media[]; next?: [number, string]; total?: number; /** with `count`: spots on all of them nobody has named yet */ unnamed?: number }
/** What else a grid may sort and group photos by (`Find`): title ('' without one), when it was added and changed; and of each label those that have it, all and those given by hand. */
export type More = { rows: [id: string, title: string, created: number, updated: number][]; labels: [label: string, ids: string[], hand: string[]][] }
export type Rest = { entries: Media[]; next?: string }
/** Name, how many, the newest. */
export type Counts = [string, number, string][]
/** All stacks (stacks.ts), in each the one on top first; without: nothing changed since `of`. `left`: so many photos still have to be compared. */
export type Stacks = { of: string; left: number; stacks?: string[][] }
/**
 * What stacks in stacks (piles.ts) are asked for with: the events of the address book, and as with `Stacks` the
 * labels that count for the front. The server knows nothing of the address book: `labels` are those there are, for
 * whatever was given one by hand, and for what was found on pictures and on files; `now`: who somebody merged is by now.
 */
export type PilesOf = { events: Span[]; front: string[]; /** with `all`: what there is besides the files, notes too, and which files are recipes */ things?: Taken[]; labels?: { all: string[]; media: string[]; file: string[]; /** those that make a text a recipe or instructions */ guides?: string[] }; now?: [string, string][]; /** where the places of the address book are */ places?: [id: string, at: LngLat][]; known?: string } & Partial<Scope>
/** Without `items`: they are as they were with this `of`. */
export type Piles = { of: string; items?: (string | Pile)[] }
/** What photos are looked for that are similar to a photo of the library, or to this (`like`), and of a file that is not in it which are in one stack with it. */
export type Similar = { id?: string; like?: Like; file?: Pictured }
/** `stack`: only of a file, those it would be in one stack with. `similar`: all others, the most similar first. */
export type Likes = { stack: string[]; similar: string[] }
export type Years = number[]
/** How many entries there are, up to which change, and how many ids are taken. */
export type Many = { entries: number; until: number; ids: number }
