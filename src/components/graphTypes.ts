import type { SimulationNodeDatum } from 'd3-force'

// ------------------------------------------------------------------ the layout

export type Ctx = {
  n: number // real nodes are 0..n-1, anchors n..
  ids: string[]
  info: NodeInfo[]
  box: Box[]
  adj: Adj // without core members; real ↔ real and real ↔ anchor
  pos: P[]
  anchorLabel: string[]
  anchorId: string[]
  /** where people live, as unit vectors (for the map-like arrangement of the groups) */
  geo: Map<number, [number, number, number]>
  /** shared traits (anchors and wider areas) by member, to arrange the top-level groups */
  traits: { weight: number; members: number[] }[]
}
export type Placed = { ids: number[]; r: number } // positions in ctx.pos, centred on (0, 0)

export const isReal = (c: Ctx, i: number) => i < c.n

// ------------------------------------------------------------------ geometry helpers

export type P = { x: number; y: number }

// ------------------------------------------------------------------ community detection

export type Adj = [number, number][][] // node → [neighbour, weight]

/*
 * Graph layout: groups first, then the people in them. Deterministic (same data → same picture on
 * every device) and fast (well under 500 ms for a few thousand people), computed in a worker.
 *
 * 1. Core members have no pull: they are left out of grouping and forces and are placed last,
 *    next to the group they fit best, with the people who only know them circling around them.
 * 2. Groups are found with Louvain community detection (modularity), each community split into
 *    its connected parts afterwards (like Leiden, so a group is never two unrelated halves).
 *    Shared traits count as invisible anchors (an organisation, a street, a part of town, a
 *    postcode, a town, a family name): every member is tied to the anchor, so people of the same
 *    club end up together even if not every connection between them is entered. Anchors are
 *    never drawn; organisations that are hidden in the graph still pull this way.
 *    People left without a group (they only know core members) join the group they share the
 *    most with (town, region, country …), see `adoptLoners`.
 * 3. Every group is laid out on its own, as an island: a group where (nearly) everybody knows
 *    everybody becomes an even circle; a looser one gets a small force layout, around its anchors;
 *    a big one is split again into sub-groups (islands within the island).
 * 4. The islands are packed with a clear gap between them. Related groups sit close to each other:
 *    connections between them, and shared traits of their people (same organisation, same town,
 *    same postcode area or region), so groups in Bonn end up next to groups in Köln, not Berlin.
 *    After a change, groups stay where they were and the picture is turned back to match the last
 *    one, so the graph does not spin. People who belong to several groups about equally ("bridges")
 *    are not put into one of them: they sit in the gap between their groups.
 * 5. Every node takes the room of its name label (a rectangle, measured text width): no two names
 *    overlap, in groups and between them.
 */

type NodeInfo = {
  core: boolean
  org: boolean
  /** a photo or a file: a small square with its picture or the sign of what it is, its name only when asked for */
  file?: boolean
  label: string
  degree: number
  /** width of the name / sub-info line in px (12px / 10px font); 0 = no sub-info */
  nameW: number
  hintW: number
}
/** group: index of the top-level group (island) the node belongs to, -1 for core, loners and bridges */
export type LayoutNode = SimulationNodeDatum & NodeInfo & { id: string; group: number }
/** a shared trait (organisation, address part, family name): pulls its members together, never drawn */
export type Anchor = { id: string; label: string; weight: number; members: string[]; between?: boolean }
export type LayoutGroup = { x: number; y: number; r: number; label: string; size: number }
/** a top-level group as remembered for the next layout: stable key, fingerprint of its inside, its people */
export type IslandMemory = [key: string, sig: string, ids: string[], full?: string]
/** A part of the picture that is laid out on its own: who is in the same areas (model/areas/frames.ts), and the room it got. */
export type LayoutPart = { areas: string[]; ids: string[]; col: number; row: number; x0: number; y0: number; x1: number; y1: number }
export type LayoutResult = { nodes: LayoutNode[]; groups: LayoutGroup[]; islands: IslandMemory[]; parts?: LayoutPart[] }

export type LayoutRequest = {
  ids: string[]
  info: NodeInfo[]
  pairs: { key: string; a: string; b: string; weight: number }[]
  anchors: Anchor[]
  /** positions from the last layout, so groups stay roughly where they were */
  previous: [string, number, number][]
  /** the top-level groups of the last layout: they keep their key, place and (if unchanged) their inside */
  previousIslands?: IslandMemory[]
  /** where people live (longitude, latitude; mean of their current addresses): new groups are placed like on a map */
  geo?: [string, number, number][]
  first: boolean
  /** frames of areas: which areas the name of each of `ids` lies in, and the areas that get a frame */
  frames?: { of: string[][]; shown: string[]; /** the area that is the ground, if it is shown */ ground?: string }
}

/** Room between two parts: the frames of several areas stand in it, one inside the other. */
export const PART_GAP = 240
/** How far out the frame of the ground lies: far enough that it is out of sight as soon as one looks closer. */
export const GROUND_PAD = 900
/** A part nobody is in: an empty area is shown, too. */
export const EMPTY_PART = { w: 220, h: 150 }

/** base size by kind, plus a little more for well-connected people and organisations */
export const radius = (n: { core: boolean; org: boolean; file?: boolean; degree?: number }) =>
  n.file ? 12 : (n.core ? 22 : n.org ? 17 : 15) + Math.min(12, Math.max(0, Math.sqrt(n.degree ?? 0) - 1) * 4)

/** Room a node takes: circle plus name (and sub-info) below it, with a little air. */
export type Box = { hw: number; top: number; bottom: number }
export function boxOf(n: NodeInfo): Box {
  const r = radius(n)
  return { hw: Math.max(r, Math.max(n.nameW, n.hintW) / 2) + 7, top: r + 5, bottom: r + (n.hintW ? 31 : 19) + 5 }
}

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
export const seeded = (seed: number) => {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}

export const GROUP_GAP = 110 // free space between top-level groups
export const SUB_GAP = 46 // between sub-groups inside a group
