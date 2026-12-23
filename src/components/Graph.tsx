import type { Simulation } from 'd3-force'
import { Eye, Loader2, LocateFixed, Minus, Plus, Users } from 'lucide-react'
import { isDark, onDarkChange } from '@/hooks/useDark'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { throttledSave, useUi } from '@/state/ui'
import { useDocVersion, type PresenceState } from '@/hooks/useY'
import { addressMatchIds } from '@/model/addressSearch'
import { personColor, textOn } from '@/model/colors'
import { filteredIds, filteredLinks } from '@/model/filter'
import { addressTypeOf, categoryOf, isPassing, propsOf, currentPhoto, dirRelative, displayName, docStamp, initials, kindOf, linkEnded, liveCategories, pairKey, personSubInfo, VISIBLE_KEYS, type Link } from '@/model/ops'
import { cachedPhotoSrc, onPhotosChanged, photoSrc } from '@/model/photos'
import { getRoots, KIND, type Direction } from '@/model/schema'
import { languageSpeakers } from '@/model/languagePeople'
import { ALL_TRAITS, categoryWeight, graphAnchors, traitAnchors, TRAITS, type TraitKey } from '@/model/graphAnchors'
import { adjacency, shortestPath } from '@/model/stats'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { controlColumn, floatPill, MainViewNav, toolbarRight } from './MainViewSwitch'
import { PersonContextMenu, personMenuBusy, pointOf } from './PersonActions'
import { boxOf, computeLayout, dragSimulation, fitView, radius, type IslandMemory, type LayoutGroup, type LayoutNode, type LayoutRequest, type LayoutResult } from './graphLayout'
import { loadGeo } from '@/model/geoCache'
import { placeOf } from '@/model/geoPeople'
import { orgEmoji } from '@/model/places'
import { partsOf } from '@/model/address'

type Node = LayoutNode
/** One drawn line per category between two nodes (direction relative to a → b). */
/** dir null: an undirected category (no arrows); past: every connection of it here has ended (dashed) */
type Line = { category: string; color: string; label: string; dir: Direction | null; past: boolean }
type Pair = { a: string; b: string; links: Link[] }
type Emphasis = { primary: Set<string>; nodes: Set<string>; edges: Set<string> } | null
type ViewT = { x: number; y: number; k: number }
/** far enough out to see a few thousand people at once */
const MIN_ZOOM = 0.03

// ------------------------------------------------------------------ view settings (this browser only)

export type CatMode = 'hidden' | 'normal' | 'prominent'
/** lines of core members: as all others, faint (until emphasised), or hidden (until emphasised) */
export type CoreLines = 'normal' | 'faint' | 'hidden'
/** how groups are formed: by connections (with a few shared traits), or by connections and all traits */
export type Grouping = 'links' | 'traits'
type GraphView = { cats: Record<string, CatMode>; coreLines?: CoreLines; groupNames?: boolean; grouping?: Grouping; traitsOff?: TraitKey[]; v?: number }
/** Bump to reset the saved per-category modes once (v2: everything "Hervor" by default). */
const VIEW_VERSION = 2
const loadView = (): GraphView => {
  try {
    const saved = JSON.parse(localStorage.getItem('graphView') ?? '{}')
    if ((saved.v ?? 1) < VIEW_VERSION) return { cats: {}, v: VIEW_VERSION }
    return { cats: {}, ...saved }
  } catch {
    return { cats: {} }
  }
}

const saveCamera = throttledSave('graphCamera')

/**
 * The last layout of each kind of grouping on this device (positions and groups), so the next
 * one starts from it, also after a reload or a switch to another view: groups stay where they
 * were instead of the picture being laid out (and turned) anew.
 */
type LayoutMemory = { positions: [string, number, number][]; islands: IslandMemory[] }
const memoryKey = (mode: string) => 'graphLayout:' + mode
const loadMemory = (mode: string): LayoutMemory | null => {
  try {
    const m = JSON.parse(localStorage.getItem(memoryKey(mode)) ?? 'null')
    return m && Array.isArray(m.positions) && Array.isArray(m.islands) ? m : null
  } catch {
    return null
  }
}
const saveMemory = (mode: string, m: LayoutMemory) => {
  try {
    localStorage.setItem(memoryKey(mode), JSON.stringify({ positions: m.positions.map(([id, x, y]) => [id, Math.round(x), Math.round(y)]), islands: m.islands }))
  } catch {
    /* full or private mode: the next layout starts fresh */
  }
}

// ------------------------------------------------------------------ animation

/** displayed (animated) values; they follow their targets a bit every frame */
type NA = { x: number; y: number; s: number; o: number }
type EA = { w: number; o: number; open: number }
const ease = (cur: number, target: number, f: number) => (Math.abs(target - cur) < 0.002 ? target : cur + (target - cur) * f)

/** Merge links of one pair per category; direction becomes 'both' if both ways exist. */
function linesFor(cat: (id: string) => ReturnType<typeof categoryOf>, a: string, links: Link[], mode: (cat: string) => CatMode): Line[] {
  const by = new Map<string, Link[]>()
  for (const l of links) by.set(l.category, [...(by.get(l.category) ?? []), l])
  return [...by.entries()].map(([category, ls]) => {
    const c = cat(category)
    const dirs = new Set(ls.map((l) => dirRelative(l, a)))
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    const past = ls.every(linkEnded)
    return { category, color: mode(category) === 'prominent' ? c.color : c.muted, label: (past && c.labelPast) || c.label, dir: c.directed ? dir : null, past }
  })
}

// ------------------------------------------------------------------ layout in the background

let worker: Worker | null | undefined
/** One layout worker per page; null if workers aren't available (then the layout runs here). */
function layoutWorker() {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./graphLayout.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      worker = null
    }
  }
  return worker
}

// ------------------------------------------------------------------ drawing helpers

let measureCtx: CanvasRenderingContext2D | null = null
/** width of a text in px, as the canvas draws it */
function textWidth(text: string, font: string) {
  if (!text) return 0
  measureCtx ??= document.createElement('canvas').getContext('2d')
  if (!measureCtx) return text.length * 6.6
  measureCtx.font = font
  return measureCtx.measureText(text).width
}

/** Convex hull (monotone chain) of points. */
function hull(points: { x: number; y: number }[]) {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (p.length < 3) return p
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: typeof p = [], upper: typeof p = []
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop()
    lower.push(q)
  }
  for (let i = p.length - 1; i >= 0; i--) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p[i]) <= 0) upper.pop()
    upper.push(p[i])
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

type Ctx2D = CanvasRenderingContext2D
type Colors = { fg: string; muted: string; font: string; halo: string; hull: string; orgBg: string; orgLine: string; selected: string }

function shapePath(c: Ctx2D, org: boolean, x: number, y: number, r: number) {
  c.beginPath()
  if (org) c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45)
  else c.arc(x, y, r, 0, Math.PI * 2)
}

/** Arrow head like the SVG marker (viewBox 10, refX 9, size 4.5 × stroke width). */
function arrow(c: Ctx2D, x: number, y: number, dx: number, dy: number, sw: number, color: string) {
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len, uy = dy / len
  const u = 0.45 * sw
  const tipX = x + ux * u, tipY = y + uy * u
  const bx = x - ux * 9 * u, by = y - uy * 9 * u
  c.beginPath()
  c.moveTo(tipX, tipY)
  c.lineTo(bx - uy * 5 * u, by + ux * 5 * u)
  c.lineTo(bx + uy * 5 * u, by - ux * 5 * u)
  c.closePath()
  c.fillStyle = color
  c.fill()
}

/**
 * The network, drawn on a canvas. Layout in graphLayout.ts (deterministic, groups get their own
 * areas), computed in a background worker.
 * - selecting or hovering emphasises the node, its neighbours and the lines between them;
 *   with several selected, the network between them. Everything else steps back.
 * - sizes, line widths, splitting of bundles and new nodes are animated
 * - Apple-style input: scroll/two-finger swipe pans, pinch (trackpad or touch) zooms,
 *   dragging a node moves it, dragging the background pans
 * - zooming in keeps lines and names at the same size on screen
 * - panning, zooming and animations only redraw the canvas (no React work); only what is on
 *   screen is drawn, and names, photos and arrows are left out while they would be tiny
 */
export const Graph = memo(function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, provider, status, user, selection, clickThing, clickGround, select, filter, setFilter, picked } = useApp()
  // the graph follows changes once editing pauses for a second, and only recomputes when
  // something it shows changed (names, sub-info, photos, connections, categories, core members)
  const version = useDocVersion(doc, { debounceMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamp = useMemo(() => docStamp(doc, { links: true, keys: [...VISIBLE_KEYS, 'adr', 'date', 'lang'] }) ?? 'v' + version, [doc, version])
  const { things, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<{ node?: string; pair?: string } | null>(null)
  const [gv, setGv] = useState<GraphView>(loadView)
  const [empty, setEmpty] = useState(false)
  /** the first layout is still being computed */
  const [laying, setLaying] = useState(true)
  useEffect(() => {
    try {
      localStorage.setItem('graphView', JSON.stringify(gv))
    } catch {
      /* ignore */
    }
  }, [gv])
  const modeOf = (cat: string): CatMode => gv.cats[cat] ?? 'prominent'
  const coreLines: CoreLines = gv.coreLines ?? 'normal'
  const groupNames = gv.groupNames ?? false
  const grouping: Grouping = gv.grouping ?? 'links'
  const traitsOff = gv.traitsOff ?? []

  // ---------------------------------------------------------------- data (only when the document or filters change)
  const data = useMemo(() => {
    const nodeIds = filteredIds(doc, filter, { graph: true })
    const visible = new Set(nodeIds)
    const pairs = new Map<string, Pair>()
    for (const l of filteredLinks(doc, filter)) {
      if (!visible.has(l.from) || !visible.has(l.to) || (gv.cats[l.category] ?? 'prominent') === 'hidden') continue
      const key = pairKey(l.from, l.to)
      const [a, b] = key.split('|')
      const p = pairs.get(key) ?? { a, b, links: [] }
      p.links.push(l)
      pairs.set(key, p)
    }
    const cats = new Map<string, ReturnType<typeof categoryOf>>()
    const cat = (id: string) => {
      let c = cats.get(id)
      if (!c) cats.set(id, (c = categoryOf(doc, id)))
      return c
    }
    const lineMap = new Map([...pairs.entries()].map(([key, p]) => [key, linesFor(cat, p.a, p.links, (c) => gv.cats[c] ?? 'prominent')]))
    const degree = new Map<string, number>()
    for (const p of pairs.values()) for (const id of [p.a, p.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
    // names, hints, initials and photos are computed lazily, only for nodes that get drawn with them
    const lazy = <T,>(f: (id: string) => T) => {
      const cache = new Map<string, T>()
      return (id: string) => {
        if (!cache.has(id)) cache.set(id, f(id))
        return cache.get(id)!
      }
    }
    const label = {
      name: lazy((id) => displayName(things.get(id))),
      hint: lazy((id) => personSubInfo(doc, id, things.get(id), 'short')),
      emoji: lazy((id) => orgEmoji(things.get(id))),
      initials: lazy((id) => initials(things.get(id))),
      photo: lazy((id) => currentPhoto(things.get(id))),
    }
    // layout input: connection weights by category, shared traits (anchors), sizes of the names
    const weightOf = (p: Pair) => [...new Set(p.links.map((l) => l.category))].reduce((s, c) => s + categoryWeight(c), 0)
    const mode: Grouping = gv.grouping ?? 'links'
    const off = new Set(gv.traitsOff ?? [])
    const anchors = mode === 'traits' ? traitAnchors(doc, visible, ALL_TRAITS.filter((t) => !off.has(t))) : graphAnchors(doc, visible)
    const signature =
      mode + '|' +
      nodeIds.map((id) => id + (core.has(id) ? '*' : '') + ':' + label.name(id) + ':' + label.hint(id)).join(',') +
      '|' + [...pairs.entries()].map(([key, p]) => key + ':' + weightOf(p)).join(',') +
      '|' + anchors.map((a) => a.id + ':' + a.members.join(',')).join(';')
    return { nodeIds, visible, pairs, lineMap, degree, signature, label, anchors, weightOf, mode }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, stamp, filter, gv])

  // ---------------------------------------------------------------- everything the canvas needs, outside React
  const st = useRef({
    size: { w: 0, h: 0 },
    // where it was left (also after a reload); otherwise everything is fitted in once laid out
    view: (useUi.getState().graphCamera ?? { x: 0, y: 0, k: 1 }) as ViewT,
    nodes: new Map<string, Node>(),
    /** edges of the current layout (ids only; ends looked up in `nodes`) */
    edges: [] as { key: string; a: string; b: string }[],
    data,
    emphasis: null as Emphasis,
    expanded: null as string | null,
    selected: [] as string[],
    focusColor: new Map<string, string>(),
    anim: { nodes: new Map<string, NA>(), edges: new Map<string, EA>() },
    targets: { nodes: new Map<string, { s: number; o: number }>(), edges: new Map<string, EA>() },
    photos: new Map<string, HTMLImageElement | 'loading' | 'missing'>(),
    colors: { fg: '#18181b', muted: '#71717a', font: 'sans-serif', halo: '#ffffff', hull: '#e8edf3', orgBg: '#ffffff', orgLine: '#d4d4d8', selected: '#2563eb' } as Colors,
    grad: null as null | { person: CanvasGradient; org: CanvasGradient },
    fitted: !!useUi.getState().graphCamera,
    raf: 0,
    sim: null as Simulation<Node, undefined> | null,
    simRunning: false,
    /** top-level groups of the layout, and where their names were drawn (screen) */
    groups: [] as LayoutGroup[],
    groupRects: [] as { g: number; x0: number; y0: number; x1: number; y1: number }[],
    hoverGroup: -1,
    coreLines: 'normal' as CoreLines,
    groupNames: false,
  }).current

  /** starts the animation loop (draws the next frame); set once the canvas is ready */
  const kickRef = useRef<() => void>(() => {})

  // ---------------------------------------------------------------- layout (background) when the structure changes
  const seq = useRef(0)
  // map data (where people live) comes from this device's cache: read before the first layout
  const [geoReady, setGeoReady] = useState(false)
  useEffect(() => void loadGeo().then(() => setGeoReady(true)), [])
  const lastIslands = useRef<{ mode: string; islands: IslandMemory[] } | null>(null)
  useEffect(() => {
    if (!geoReady) return
    const { nodeIds, pairs, degree, label, anchors, weightOf, mode } = data
    const font = st.colors.font
    // the last picture of this kind of grouping: the one on screen, else the one remembered,
    // else none (a new kind of grouping starts fresh, groups placed like on a map)
    const onScreen = lastIslands.current?.mode === mode && st.nodes.size > 0
    const mem = onScreen ? null : loadMemory(mode)
    const previous: [string, number, number][] = onScreen ? [...st.nodes.values()].map((n) => [n.id, n.x ?? 0, n.y ?? 0]) : (mem?.positions ?? [])
    const previousIslands = onScreen ? lastIslands.current!.islands : (mem?.islands ?? [])
    // where people live: mean of their current addresses on the map (if the map knows them)
    const geo: [string, number, number][] = []
    for (const id of nodeIds) {
      let lon = 0, lat = 0, k = 0
      for (const [, p] of propsOf(things.get(id), 'adr')) {
        if (String(p.get('end') ?? '').trim() || isPassing(addressTypeOf(doc, p.get('label')))) continue
        const at = placeOf(partsOf(p))
        if (!at) continue
        lon += at.entry.center[0]
        lat += at.entry.center[1]
        k++
      }
      if (k) geo.push([id, lon / k, lat / k])
    }
    const req: LayoutRequest = {
      ids: nodeIds,
      // names are measured as drawn (bold when emphasised: a little wider)
      info: nodeIds.map((id) => ({
        core: core.has(id),
        org: kindOf(things.get(id)) === KIND.org,
        label: label.name(id),
        degree: degree.get(id) ?? 0,
        nameW: textWidth(label.name(id), `600 12px ${font}`),
        hintW: textWidth(label.hint(id), `400 10px ${font}`),
      })),
      pairs: [...pairs.entries()].map(([key, p]) => ({ key, a: p.a, b: p.b, weight: weightOf(p) })),
      anchors,
      previous,
      previousIslands,
      geo,
      first: !previous.length,
    }
    const mine = ++seq.current
    const apply = ({ nodes, groups, islands }: LayoutResult) => {
      if (mine !== seq.current) return // a newer layout is on its way
      lastIslands.current = { mode, islands }
      saveMemory(mode, { positions: nodes.map((n) => [n.id, n.x ?? 0, n.y ?? 0]), islands })
      st.sim?.stop()
      st.simRunning = false
      st.groups = groups
      st.hoverGroup = -1
      const prev = st.nodes
      st.nodes = new Map(nodes.map((n) => {
        const old = prev.get(n.id)
        if (old?.fx != null) Object.assign(n, { x: old.x, y: old.y, fx: old.fx, fy: old.fy }) // being dragged
        return [n.id, n]
      }))
      st.edges = req.pairs.map((p) => ({ key: p.key, a: p.a, b: p.b }))
      setEmpty(nodes.length === 0)
      setLaying(nodes.length === 0)
      if (!st.fitted && nodes.length && st.size.w >= 50) {
        st.fitted = true
        st.view = fitView(nodes, st.size.w, st.size.h, st.groups)
      }
      updateTargets()
      kickRef.current()
    }
    const w = layoutWorker()
    if (!w) return apply(computeLayout(req))
    const onMessage = (e: MessageEvent<LayoutResult & { seq: number }>) => e.data.seq === mine && apply(e.data)
    w.addEventListener('message', onMessage)
    w.postMessage({ ...req, seq: mine })
    return () => w.removeEventListener('message', onMessage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.signature, geoReady])

  // ---------------------------------------------------------------- emphasis (selection / hover)
  // ringed: the open and the chosen people
  const selectedIds = useMemo(() => [...new Set([...(selection.kind === 'things' ? selection.ids : []), ...picked])], [selection, picked])
  const emphasis: Emphasis = useMemo(() => {
    const { pairs, visible } = data
    const pairList = [...pairs.entries()]
    const around = (id: string) => {
      const nodes = new Set([id]), es = new Set<string>()
      for (const [key, p] of pairList)
        if (p.a === id || p.b === id) {
          es.add(key)
          nodes.add(p.a)
          nodes.add(p.b)
        }
      return { primary: new Set([id]), nodes, edges: es }
    }
    if (hover?.node && visible.has(hover.node)) return around(hover.node)
    if (hover?.pair && pairs.has(hover.pair)) {
      const p = pairs.get(hover.pair)!
      return { primary: new Set([p.a, p.b]), nodes: new Set([p.a, p.b]), edges: new Set([hover.pair]) }
    }
    if (selection.kind === 'things') {
      const ids = selection.ids.filter((id) => visible.has(id))
      if (ids.length === 1) return around(ids[0])
      if (ids.length > 1) {
        // the network between them: direct links plus the shortest path between every two of them
        const set = new Set(ids)
        const nodes = new Set(ids)
        const es = new Set(pairList.filter(([, p]) => set.has(p.a) && set.has(p.b)).map(([key]) => key))
        const adj = adjacency(pairList.map(([, p]) => p))
        for (let i = 0; i < ids.length; i++)
          for (let j = i + 1; j < ids.length; j++) {
            const path = shortestPath(adj, ids[i], ids[j])
            if (!path) continue
            path.forEach((id, n) => {
              nodes.add(id)
              if (n) es.add(pairKey(path[n - 1], id))
            })
          }
        return { primary: set, nodes, edges: es }
      }
    }
    if (selection.kind === 'adr') {
      // everyone sharing that part of an address, and the links between them
      const set = new Set(addressMatchIds(doc, selection.facet, selection.parts).filter((id) => visible.has(id)))
      return { primary: set, nodes: set, edges: new Set(pairList.filter(([, p]) => set.has(p.a) && set.has(p.b)).map(([key]) => key)) }
    }
    if (selection.kind === 'lang') {
      const { exact } = languageSpeakers(doc, selection.tag, selection.custom)
      const set = new Set(exact.map((x) => x.id).filter((id) => visible.has(id)))
      return { primary: set, nodes: set, edges: new Set(pairList.filter(([, p]) => set.has(p.a) && set.has(p.b)).map(([key]) => key)) }
    }
    if (selection.kind === 'pair') {
      const key = pairKey(selection.a, selection.b)
      return { primary: new Set([selection.a, selection.b]), nodes: new Set([selection.a, selection.b]), edges: new Set([key]) }
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, selection, data])

  const focusColor = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of presence) if (s.focus && s.user) m.set(s.focus, s.user.id ? personColor(s.user.id) : s.user.color)
    return m
  }, [presence])

  /** animation targets from the emphasis (sizes, opacity, line widths, open bundle) */
  function updateTargets() {
    const em = st.emphasis
    const tn = new Map<string, { s: number; o: number }>()
    for (const id of st.nodes.keys()) {
      const s = !em ? 1 : em.primary.has(id) ? 1.4 : em.nodes.has(id) ? 1.18 : 0.78
      const o = !em || em.nodes.has(id) ? 1 : 0.35
      tn.set(id, { s, o })
    }
    const te = new Map<string, EA>()
    for (const e of st.edges) {
      const on = em?.edges.has(e.key)
      te.set(e.key, { w: !em ? 1 : on ? 1.9 : 0.6, o: !em ? 0.85 : on ? 1 : 0.18, open: st.expanded === e.key ? 1 : 0 })
    }
    st.targets = { nodes: tn, edges: te }
  }

  useEffect(() => {
    st.coreLines = coreLines
    st.groupNames = groupNames
    if (!groupNames) st.hoverGroup = -1
    kickRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coreLines, groupNames])

  useEffect(() => {
    st.data = data
    st.emphasis = emphasis
    st.expanded = selection.kind === 'pair' ? pairKey(selection.a, selection.b) : null
    st.selected = selectedIds
    st.focusColor = focusColor
    updateTargets()
    kickRef.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emphasis, selection, selectedIds, focusColor, data])

  // ---------------------------------------------------------------- drawing
  useLayoutEffect(() => {
    const canvas = canvasRef.current!
    const container = containerRef.current!
    const c = canvas.getContext('2d')!
    // unit gradients (drawn under scale(r)), like the SVG's objectBoundingBox gradients
    const grad = (top: string, bottom: string) => {
      const g = c.createLinearGradient(0, -1, 0, 1)
      g.addColorStop(0, top)
      g.addColorStop(1, bottom)
      return g
    }
    // colours from the page (dark mode follows the system and may change while open)
    const readColors = () => {
      const dark = isDark()
      const css = getComputedStyle(container)
      const probe = document.createElement('span')
      probe.className = 'text-muted-foreground'
      container.appendChild(probe)
      st.colors = {
        fg: css.color || '#18181b',
        muted: getComputedStyle(probe).color || '#71717a',
        font: css.fontFamily || 'sans-serif',
        halo: dark ? '#0a0a0a' : '#ffffff',
        hull: dark ? '#1f2633' : '#e8edf3',
        orgBg: '#ffffff',
        orgLine: dark ? '#52525b' : '#d4d4d8',
        selected: dark ? '#3b82f6' : '#2563eb',
      }
      probe.remove()
      st.grad = dark
        ? { person: grad('#a1a1aa', '#52525b'), org: grad('#94a3b8', '#334155') }
        : { person: grad('#d4d4d8', '#71717a'), org: grad('#94a3b8', '#475569') }
    }
    readColors()
    const offDark = onDarkChange(() => {
      readColors()
      kickRef.current()
    })

    const photo = (id: string) => {
      const p = st.photos.get(id)
      if (p) return typeof p === 'object' ? p : null
      st.photos.set(id, 'loading')
      const load = (src: string | null | undefined) => {
        if (!src) return st.photos.set(id, 'missing')
        const img = new Image()
        img.onload = () => {
          st.photos.set(id, img)
          kickRef.current()
        }
        img.onerror = () => st.photos.set(id, 'missing')
        img.src = src
      }
      const cached = cachedPhotoSrc(id)
      if (cached) load(cached)
      else void photoSrc(id).then(load)
      return null
    }

    const draw = () => {
      const { w, h } = st.size
      const dpr = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, canvas.width, canvas.height)
      const { x: vx, y: vy, k } = st.view
      c.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 + vx), dpr * (h / 2 + vy))
      const screen = 1 / Math.max(k, 1) // lines, names, rings: constant on screen above 100 %
      const lineW = Math.max(2 * screen, 1 / k)
      const nodeScale = Math.min(1, 1 / Math.sqrt(k))
      const showNames = k >= 0.45
      // visible area in graph coordinates (with a margin for names and rings)
      const m = 120 / k
      const x0 = (-w / 2 - vx) / k - m, x1 = (w / 2 - vx) / k + m
      const y0 = (-h / 2 - vy) / k - m, y1 = (h / 2 - vy) / k + m
      const { anim, nodes, data, emphasis: em, selected, focusColor, colors } = st
      const disp = (id: string) => anim.nodes.get(id)
      const rOf = (n: Node, d: NA) => radius(n) * nodeScale * d.s

      // the group whose name is under the pointer: a soft area around its members
      if (st.hoverGroup >= 0) {
        const corners: { x: number; y: number }[] = []
        for (const n of nodes.values()) {
          const d = disp(n.id)
          if (n.group !== st.hoverGroup || !d) continue
          const b = boxOf(n)
          corners.push({ x: d.x - b.hw, y: d.y - b.top }, { x: d.x + b.hw, y: d.y - b.top }, { x: d.x - b.hw, y: d.y + b.bottom }, { x: d.x + b.hw, y: d.y + b.bottom })
        }
        const pts = hull(corners)
        if (pts.length >= 3) {
          c.beginPath()
          pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)))
          c.closePath()
          c.fillStyle = c.strokeStyle = colors.hull
          c.lineWidth = 36
          c.lineJoin = 'round'
          c.fill()
          c.stroke()
        }
      }

      // lines
      for (const e of st.edges) {
        const sN = nodes.get(e.a), tN = nodes.get(e.b)
        const s = disp(e.a), t = disp(e.b), ea = anim.edges.get(e.key)
        if (!sN || !tN || !s || !t || !ea || ea.o < 0.01) continue
        // lines of core members: maybe faint or hidden (unless emphasised)
        const coreEdge = (sN.core || tN.core) && !em?.edges.has(e.key)
        if (coreEdge && st.coreLines === 'hidden') continue
        const fade = coreEdge && st.coreLines === 'faint' ? 0.15 : 1
        if (Math.max(s.x, t.x) < x0 || Math.min(s.x, t.x) > x1 || Math.max(s.y, t.y) < y0 || Math.min(s.y, t.y) > y1) continue
        const lines = data.lineMap.get(e.key) ?? []
        const dx = t.x - s.x, dy = t.y - s.y
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len, uy = dy / len
        const nx = -uy, ny = ux
        // closed: tight parallel bundle; open: arcs whose ends stay together and spread in the middle
        const apart = (3 + ea.open * 26) * screen
        const rs = rOf(sN, s) + 3 * screen, rt = rOf(tN, t) + 3 * screen
        const sw = lineW * ea.w * (1 + ea.open * 0.25)
        const tiny = sw * k < 0.6 // thinner than a pixel on screen: no arrows
        c.globalAlpha = ea.o * fade
        lines.forEach((ln, i) => {
          const off = (i - (lines.length - 1) / 2) * apart
          const endOff = (i - (lines.length - 1) / 2) * 3 * screen * (1 - ea.open)
          const lx1 = s.x + ux * rs + nx * endOff, ly1 = s.y + uy * rs + ny * endOff
          const lx2 = t.x - ux * rt + nx * endOff, ly2 = t.y - uy * rt + ny * endOff
          // quadratic curve whose middle sits at `off`
          const cx = (lx1 + lx2) / 2 + nx * (2 * off - endOff), cy = (ly1 + ly2) / 2 + ny * (2 * off - endOff)
          c.beginPath()
          c.moveTo(lx1, ly1)
          c.quadraticCurveTo(cx, cy, lx2, ly2)
          c.strokeStyle = ln.color
          c.lineWidth = sw
          // ended connections: same colour, dashed
          if (ln.past) c.setLineDash([Math.max(sw * 3, 4 * screen), Math.max(sw * 2.5, 3 * screen)])
          c.stroke()
          if (ln.past) c.setLineDash([])
          if (!tiny) {
            if (ln.dir === 'ab' || ln.dir === 'both') arrow(c, lx2, ly2, lx2 - cx, ly2 - cy, sw, ln.color)
            if (ln.dir === 'ba' || ln.dir === 'both') arrow(c, lx1, ly1, lx1 - cx, ly1 - cy, sw, ln.color)
          }
          if (ea.open > 0.05) {
            const mx = 0.25 * lx1 + 0.5 * cx + 0.25 * lx2, my = 0.25 * ly1 + 0.5 * cy + 0.25 * ly2
            const angle = Math.atan2(dy, dx)
            const readable = angle > Math.PI / 2 || angle < -Math.PI / 2 ? angle + Math.PI : angle
            const fs = 10 * screen
            c.save()
            c.globalAlpha = ea.o * fade * ea.open
            c.translate(mx, my)
            c.rotate(readable)
            c.font = `500 ${fs}px ${colors.font}`
            const bw = c.measureText(ln.label).width + 12 * screen
            c.beginPath()
            c.roundRect(-bw / 2, -fs * 0.85, bw, fs * 1.7, fs * 0.85)
            c.fillStyle = ln.color
            c.fill()
            c.fillStyle = textOn(ln.color)
            c.textAlign = 'center'
            c.textBaseline = 'middle'
            c.fillText(ln.label, 0, 0)
            c.restore()
          }
        })
      }

      // nodes
      c.textAlign = 'center'
      c.textBaseline = 'alphabetic'
      c.lineJoin = 'round'
      for (const n of nodes.values()) {
        const d = disp(n.id)
        if (!d || d.o < 0.01 || d.x < x0 || d.x > x1 || d.y < y0 || d.y > y1) continue
        const r = rOf(n, d)
        if (r <= 0.01) continue
        const sel = selected.includes(n.id)
        const other = focusColor.get(n.id)
        const emph = em?.nodes.has(n.id)
        const withName = showNames
        const lab = data.label
        c.globalAlpha = d.o
        if (other) {
          shapePath(c, n.org, d.x, d.y, r + 7 * screen)
          c.setLineDash([4 * screen, 3 * screen])
          c.strokeStyle = other
          c.lineWidth = 3 * screen
          c.stroke()
          c.setLineDash([])
        }
        if (sel) {
          shapePath(c, n.org, d.x, d.y, r + 4 * screen)
          c.strokeStyle = colors.selected
          c.lineWidth = 3 * screen
          c.stroke()
        }
        // photos only once they are big enough on screen to be recognisable
        const photoId = r * k > 6 ? lab.photo(n.id) : undefined
        const img = photoId ? photo(photoId) : null
        if (img) {
          if (n.org) {
            shapePath(c, true, d.x, d.y, r)
            c.fillStyle = colors.orgBg
            c.fill()
            c.strokeStyle = colors.orgLine
            c.lineWidth = 1
            c.stroke()
            const box = r * 1.7, scale = Math.min(box / img.width, box / img.height)
            c.drawImage(img, d.x - (img.width * scale) / 2, d.y - (img.height * scale) / 2, img.width * scale, img.height * scale)
          } else {
            c.save()
            shapePath(c, false, d.x, d.y, r)
            c.clip()
            const side = Math.min(img.width, img.height)
            c.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, d.x - r, d.y - r, r * 2, r * 2)
            c.restore()
          }
        } else {
          c.save()
          c.translate(d.x, d.y)
          c.scale(r, r)
          shapePath(c, n.org, 0, 0, 1)
          c.fillStyle = n.org ? st.grad!.org : st.grad!.person
          c.fill()
          c.restore()
          if (r * k > 5) {
            const emoji = lab.emoji(n.id)
            c.font = `600 ${r * (emoji ? 1.05 : 0.75)}px ${colors.font}`
            c.fillStyle = 'white'
            c.textBaseline = 'middle'
            c.fillText(emoji || lab.initials(n.id), d.x, d.y + r * (emoji ? 0.08 : 0.03))
            c.textBaseline = 'alphabetic'
          }
        }
        if (withName) {
          const fs = 12 * screen
          c.font = `${emph ? 600 : 400} ${fs}px ${colors.font}`
          c.strokeStyle = colors.halo
          c.lineWidth = 3 * screen
          const ny = d.y + r + 15 * screen
          const name = lab.name(n.id), hint = lab.hint(n.id)
          c.strokeText(name, d.x, ny)
          c.fillStyle = colors.fg
          c.fillText(name, d.x, ny)
          if (hint) {
            c.font = `400 ${10 * screen}px ${colors.font}`
            c.strokeText(hint, d.x, ny + 13 * screen)
            c.fillStyle = colors.muted
            c.fillText(hint, d.x, ny + 13 * screen)
          }
        }
      }
      c.globalAlpha = 1

      // zoomed out: names of the groups, and as many names of people as fit without overlapping
      // (most important first: core members, selected, emphasised, best connected)
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      const toScreen = (x: number, y: number) => ({ x: w / 2 + vx + x * k, y: h / 2 + vy + y * k })
      const taken: { x0: number; y0: number; x1: number; y1: number }[] = []
      const free = (r: { x0: number; y0: number; x1: number; y1: number }) => !taken.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0)
      st.groupRects = []
      const groupAlpha = Math.max(0, Math.min(1, (0.8 - k) / 0.3))
      if (st.groupNames && (groupAlpha > 0.02 || st.hoverGroup >= 0)) {
        c.textAlign = 'center'
        c.textBaseline = 'alphabetic'
        st.groups.forEach((g, gi) => {
          const hot = gi === st.hoverGroup
          const p = toScreen(g.x, g.y - g.r)
          const fs = hot ? 15 : 14
          c.font = `600 ${fs}px ${colors.font}`
          const tw = c.measureText(g.label).width
          const rect = { x0: p.x - tw / 2 - 6, y0: p.y - fs - 4, x1: p.x + tw / 2 + 6, y1: p.y + 4 }
          if (rect.x1 < 0 || rect.x0 > w || rect.y1 < 0 || rect.y0 > h) return
          if (!hot && !free(rect)) return
          taken.push(rect)
          st.groupRects.push({ g: gi, ...rect })
          c.globalAlpha = hot ? 1 : groupAlpha
          c.strokeStyle = colors.halo
          c.lineWidth = 4
          c.lineJoin = 'round'
          c.strokeText(g.label, p.x, p.y)
          c.fillStyle = hot ? colors.fg : colors.muted
          c.fillText(g.label, p.x, p.y)
        })
      }
      if (!showNames) {
        const lab = data.label
        const cand: { n: Node; d: NA; prio: number; must: boolean }[] = []
        for (const n of nodes.values()) {
          const d = disp(n.id)
          if (!d || d.o < 0.3 || d.x < x0 || d.x > x1 || d.y < y0 || d.y > y1) continue
          const must = n.core || selected.includes(n.id) || !!em?.nodes.has(n.id)
          if (!must && k < 0.12) continue
          cand.push({ n, d, must, prio: (must ? 1e6 : 0) + n.degree })
        }
        cand.sort((a, b) => b.prio - a.prio || (a.n.id < b.n.id ? -1 : 1))
        c.font = `400 11px ${colors.font}`
        c.lineWidth = 3
        let shown = 0
        for (const { n, d, must } of cand) {
          if (!must && shown >= 300) break
          const p = toScreen(d.x, d.y)
          const rs = rOf(n, d) * k
          const tw = (n.nameW * 11) / 12
          const rect = { x0: p.x - tw / 2 - 3, y0: p.y + rs + 1, x1: p.x + tw / 2 + 3, y1: p.y + rs + 16 }
          if (!must && !free(rect)) continue
          taken.push(rect)
          shown++
          c.globalAlpha = d.o
          const name = lab.name(n.id)
          c.strokeStyle = colors.halo
          c.strokeText(name, p.x, p.y + rs + 12)
          c.fillStyle = colors.fg
          c.fillText(name, p.x, p.y + rs + 12)
        }
      }
      c.globalAlpha = 1
    }

    /** one animation step: displayed values follow their targets; true while something moves */
    const step = () => {
      const { nodes: tn, edges: te } = st.targets
      const a = st.anim
      let moving = false
      for (const [id, t] of tn) {
        const n = st.nodes.get(id)
        if (!n) continue
        const cur = a.nodes.get(id)
        const tx = n.x ?? 0, ty = n.y ?? 0
        if (!cur) {
          a.nodes.set(id, { x: tx, y: ty, s: 0, o: 0 }) // new nodes grow from nothing
          moving = true
          continue
        }
        const next = { x: ease(cur.x, tx, 0.35), y: ease(cur.y, ty, 0.35), s: ease(cur.s, t.s, 0.22), o: ease(cur.o, t.o, 0.22) }
        if (next.x !== tx || next.y !== ty || next.s !== t.s || next.o !== t.o) moving = true
        a.nodes.set(id, next)
      }
      for (const id of a.nodes.keys()) if (!tn.has(id)) a.nodes.delete(id)
      for (const [key, t] of te) {
        const cur = a.edges.get(key)
        if (!cur) {
          a.edges.set(key, { ...t, o: 0 })
          moving = true
          continue
        }
        const next = { w: ease(cur.w, t.w, 0.22), o: ease(cur.o, t.o, 0.22), open: ease(cur.open, t.open, 0.2) }
        if (next.w !== t.w || next.o !== t.o || next.open !== t.open) moving = true
        a.edges.set(key, next)
      }
      for (const key of a.edges.keys()) if (!te.has(key)) a.edges.delete(key)
      return moving
    }

    const frame = () => {
      st.raf = 0
      const moving = step()
      draw()
      if (moving || st.simRunning) st.raf = requestAnimationFrame(frame)
    }
    kickRef.current = () => {
      if (!st.raf) st.raf = requestAnimationFrame(frame)
    }
    const offPhotos = onPhotosChanged(() => {
      for (const [id, p] of st.photos) if (p === 'missing') st.photos.delete(id)
      kickRef.current()
    })
    const ro = new ResizeObserver(([e]) => {
      st.size = { w: e.contentRect.width, h: e.contentRect.height }
      if (!st.fitted && st.nodes.size && st.size.w >= 50) {
        st.fitted = true
        st.view = fitView([...st.nodes.values()], st.size.w, st.size.h, st.groups)
      }
      draw()
      kickRef.current()
    })
    ro.observe(container)
    kickRef.current()
    return () => {
      ro.disconnect()
      offPhotos()
      offDark()
      cancelAnimationFrame(st.raf)
      st.raf = 0
      st.sim?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------- input
  const setView = (f: (v: ViewT) => ViewT) => {
    st.view = f(st.view)
    saveCamera(st.view)
    kickRef.current()
  }
  const zoomAt = (factor: number, mx = 0, my = 0) =>
    setView((v) => {
      const k = Math.min(4, Math.max(MIN_ZOOM, v.k * factor))
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }
    })
  const local = (clientX: number, clientY: number) => {
    const r = containerRef.current!.getBoundingClientRect()
    return { x: clientX - r.left - st.size.w / 2, y: clientY - r.top - st.size.h / 2 }
  }
  const toGraph = (clientX: number, clientY: number) => {
    const p = local(clientX, clientY)
    return { x: (p.x - st.view.x) / st.view.k, y: (p.y - st.view.y) / st.view.k }
  }

  /** What is under the pointer: a node (topmost first), else the nearest line bundle. */
  const hitTest = (clientX: number, clientY: number): { node?: string; pair?: string } | null => {
    const p = toGraph(clientX, clientY)
    const k = st.view.k
    const nodeScale = Math.min(1, 1 / Math.sqrt(k))
    const screen = 1 / Math.max(k, 1)
    const list = [...st.nodes.values()]
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i]
      const d = st.anim.nodes.get(n.id)
      if (!d || d.o < 0.05) continue
      const r = radius(n) * nodeScale * d.s
      const dx = p.x - d.x, dy = p.y - d.y
      if (n.org ? Math.max(Math.abs(dx), Math.abs(dy)) <= r : dx * dx + dy * dy <= r * r) return { node: n.id }
    }
    let best: string | undefined, bestD = Infinity
    for (const e of st.edges) {
      const s = st.anim.nodes.get(e.a), t = st.anim.nodes.get(e.b), ea = st.anim.edges.get(e.key)
      if (!s || !t || !ea || ea.o < 0.05) continue
      if (st.coreLines === 'hidden' && (st.nodes.get(e.a)?.core || st.nodes.get(e.b)?.core) && !st.emphasis?.edges.has(e.key)) continue
      const lines = st.data.lineMap.get(e.key)?.length ?? 1
      const tol = (lines * (3 + ea.open * 26) * screen + 14 / k) / 2
      const dx = t.x - s.x, dy = t.y - s.y
      const u = Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.y - s.y) * dy) / (dx * dx + dy * dy || 1)))
      const dist = Math.hypot(p.x - s.x - u * dx, p.y - s.y - u * dy)
      if (dist <= tol && dist < bestD) {
        best = e.key
        bestD = dist
      }
    }
    return best ? { pair: best } : null
  }

  // wheel = pan, ctrl+wheel (trackpad pinch) = zoom; Safari gesture events = pinch
  useEffect(() => {
    const el = containerRef.current!
    let gestureScale = 1
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e.clientX, e.clientY)
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), p.x, p.y)
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
    }
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      gestureScale = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      const p = local(g.clientX, g.clientY)
      zoomAt(g.scale / gestureScale, p.x, p.y)
      gestureScale = g.scale
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', onGestureStart)
    el.addEventListener('gesturechange', onGestureChange)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', onGestureStart)
      el.removeEventListener('gesturechange', onGestureChange)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** The name of a group (zoomed out) under the pointer. */
  const groupAt = (clientX: number, clientY: number) => {
    const r = containerRef.current!.getBoundingClientRect()
    const x = clientX - r.left, y = clientY - r.top
    return st.groupRects.find((g) => x >= g.x0 && x <= g.x1 && y >= g.y0 && y <= g.y1)?.g ?? -1
  }
  const setHoverGroup = (g: number) => {
    if (st.hoverGroup === g) return
    st.hoverGroup = g
    kickRef.current()
  }
  /** Zoom to a group (click on its name). */
  /** „Mich finden“: closer to your own dot, with the people nearest to you still around it. */
  const showMe = () => {
    const me = st.nodes.get(user)
    if (!me) return
    const near = [...st.nodes.values()]
      .filter((n) => n.id !== user)
      .sort((a, b) => Math.hypot((a.x ?? 0) - (me.x ?? 0), (a.y ?? 0) - (me.y ?? 0)) - Math.hypot((b.x ?? 0) - (me.x ?? 0), (b.y ?? 0) - (me.y ?? 0)))
      .slice(0, 8)
    const v = fitView([me, ...near], st.size.w, st.size.h)
    // centred on you, not on the middle of the group
    const k = Math.min(v.k, 1.6)
    setView(() => ({ k, x: -(me.x ?? 0) * k, y: -(me.y ?? 0) * k }))
  }

  const showGroup = (g: number) => {
    const members = [...st.nodes.values()].filter((n) => n.group === g)
    if (!members.length) return
    const v = fitView(members, st.size.w, st.size.h)
    setView(() => ({ ...v, k: Math.min(v.k, 1.2) }))
  }

  /**
   * The live simulation while a node is dragged (the layout itself comes from the worker): only
   * the node and its direct contacts move, everything else stays where it is.
   */
  const dragSim = (id: string) => {
    if (!st.sim) {
      st.sim = dragSimulation([...st.nodes.values()], st.edges, id)
      st.sim.on('tick', () => kickRef.current())
      st.sim.on('end', () => (st.simRunning = false))
    }
    return st.sim
  }

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ kind: 'pan' | 'node' | 'pinch'; id?: string; group?: number; sx: number; sy: number; ox: number; oy: number; moved: boolean; d0?: number; m0?: { x: number; y: number }; v0?: ViewT } | null>(null)
  const pinchInfo = () => {
    const [a, b] = [...pointers.current.values()]
    return { d: Math.hypot(a.x - b.x, a.y - b.y), m: local((a.x + b.x) / 2, (a.y + b.y) / 2) }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    // right click: the context menu, no pan or click; a tap that closes a menu does nothing else
    if ((e.pointerType === 'mouse' && e.button !== 0) || personMenuBusy()) return
    containerRef.current!.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const { d, m } = pinchInfo()
      if (drag.current?.kind === 'node') {
        const n = st.nodes.get(drag.current.id!)
        if (n) {
          n.fx = null
          n.fy = null
        }
      }
      drag.current = { kind: 'pinch', sx: 0, sy: 0, ox: 0, oy: 0, moved: true, d0: d, m0: m, v0: st.view }
      return
    }
    const g = groupAt(e.clientX, e.clientY)
    if (g >= 0) {
      drag.current = { kind: 'pan', group: g, sx: e.clientX, sy: e.clientY, ox: st.view.x, oy: st.view.y, moved: false }
      return
    }
    const h = hitTest(e.clientX, e.clientY)
    if (h?.node) {
      const n = st.nodes.get(h.node)!
      drag.current = { kind: 'node', id: h.node, sx: e.clientX, sy: e.clientY, ox: n.x ?? 0, oy: n.y ?? 0, moved: false }
    } else drag.current = { kind: 'pan', id: h?.pair, sx: e.clientX, sy: e.clientY, ox: st.view.x, oy: st.view.y, moved: false }
  }
  const lastHover = useRef<string>('')
  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (!d) {
      if (e.pointerType !== 'mouse') return
      const g = groupAt(e.clientX, e.clientY)
      setHoverGroup(g)
      const h = g >= 0 ? null : hitTest(e.clientX, e.clientY)
      const key = h?.node ? 'n' + h.node : h?.pair ? 'p' + h.pair : ''
      containerRef.current!.style.cursor = key || g >= 0 ? 'pointer' : ''
      if (key !== lastHover.current) {
        lastHover.current = key
        setHover(h)
      }
      return
    }
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) return
      const { d: dist, m } = pinchInfo()
      const v0 = d.v0!
      const k = Math.min(4, Math.max(MIN_ZOOM, (v0.k * dist) / d.d0!))
      setView(() => ({ k, x: m.x - ((d.m0!.x - v0.x) * k) / v0.k, y: m.y - ((d.m0!.y - v0.y) * k) / v0.k }))
      return
    }
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
    if (d.kind === 'pan') {
      if (d.moved) setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }))
    } else if (d.moved) {
      const n = st.nodes.get(d.id!)
      if (!n) return
      const sim = dragSim(n.id)
      const p = toGraph(e.clientX, e.clientY)
      n.fx = p.x
      n.fy = p.y
      st.simRunning = true
      sim.alphaTarget(0.2).restart()
      kickRef.current()
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const d = drag.current
    if (d?.kind === 'pinch') {
      if (pointers.current.size === 0) drag.current = null
      return
    }
    drag.current = null
    if (!d) return
    if (d.kind === 'node') {
      const n = st.nodes.get(d.id!)
      const sim = st.sim
      sim?.alphaTarget(0)
      // the node stays where it was dropped; its contacts settle for a moment
      const release = () => {
        sim?.stop()
        if (st.sim === sim) {
          st.sim = null
          st.simRunning = false
        }
        if (n) {
          n.fx = null
          n.fy = null
        }
      }
      if (d.moved) setTimeout(release, 900)
      else {
        release()
        clickThing(d.id!, e.metaKey || e.ctrlKey || e.shiftKey)
      }
    } else if (!d.moved) {
      if (d.group != null) showGroup(d.group)
      else if (d.id) {
        const [a, b] = d.id.split('|')
        select({ kind: 'pair', a, b })
      } else clickGround()
      // a tap on the background leaves the sheet as it is (it closes with its X)
    }
  }

  /** Right click or long press: the context menu of the node under it (none on empty space). */
  const menuFor = (e: Event | undefined) => {
    const p = pointOf(e)
    const h = p && groupAt(p.x, p.y) < 0 ? hitTest(p.x, p.y) : null
    return h?.node ? [h.node] : null
  }
  // the held node does not start a drag or a click once its menu is open
  const onMenuOpen = () => {
    const d = drag.current
    if (d?.kind === 'node') {
      const n = st.nodes.get(d.id!)
      if (n) {
        n.fx = null
        n.fy = null
      }
    }
    drag.current = null
    pointers.current.clear()
  }

  return (
    <PersonContextMenu resolve={menuFor} onOpen={onMenuOpen}>
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none overflow-hidden text-foreground select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse' || drag.current) return
        lastHover.current = ''
        setHover(null)
        setHoverGroup(-1)
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {(empty || laying) && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          {!empty || !(provider.synced || status.lastSyncAt > 0) ? (
            <>
              <Loader2 className="size-4 animate-spin" /> {empty ? 'Kontakte werden geladen…' : 'Layout wird berechnet…'}
            </>
          ) : filter.categories.length || filter.coreOnly ? (
            'Keine Treffer für den Filter.'
          ) : (
            'Noch keine Kontakte.'
          )}
        </p>
      )}
      <div className={cn('pointer-events-none absolute top-3 left-(--edge-l) flex flex-wrap gap-2 [&>*]:pointer-events-auto', toolbarRight)} style={{ top: 'var(--toolbar-top)' }} onPointerDown={(e) => e.stopPropagation()}>
        <MainViewNav />
        <Popover>
          <PopoverTrigger render={<Button variant="secondary" className={floatPill} />}>
            <Eye /> Ansicht
          </PopoverTrigger>
          {/* one scroll area for the whole menu, nothing scrolls inside it */}
          <PopoverContent align="start" className="block max-h-[min(80dvh,var(--available-height))] w-[26rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-3">
            <p className="mb-1 text-sm font-medium">Ansicht</p>
            <p className="mb-3 text-xs text-muted-foreground">Gilt nur in diesem Browser.</p>
            <label className="mb-3 flex items-center justify-between gap-2 text-sm">
              Organisationen anzeigen
              <Switch checked={filter.showOrgs} onCheckedChange={(v) => setFilter({ ...filter, showOrgs: v })} />
            </label>
            <label className="mb-3 flex items-center justify-between gap-2 text-sm">
              Gruppennamen beim Rauszoomen
              <Switch checked={groupNames} onCheckedChange={(v) => setGv((g) => ({ ...g, groupNames: v }))} />
            </label>
            <div className="mb-3 flex min-w-0 items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">Linien der Kernmitglieder</span>
              <div className="inline-flex shrink-0 rounded-md bg-muted p-0.5 text-xs">
                {(['hidden', 'faint', 'normal'] as CoreLines[]).map((m) => (
                  <button
                    key={m}
                    className={cn('rounded px-1.5 py-1 text-muted-foreground', coreLines === m && 'bg-background text-foreground shadow-xs')}
                    onClick={() => setGv((g) => ({ ...g, coreLines: m }))}
                  >
                    {m === 'hidden' ? 'Aus' : m === 'faint' ? 'Blass' : 'Normal'}
                  </button>
                ))}
              </div>
            </div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Gruppieren</p>
            <label className="mb-1 flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                Nach Merkmalen gruppieren
                <span className="block text-xs text-muted-foreground">Zusätzlich zu den Verbindungen: Orte, Jahrgang, Sprachen …</span>
              </span>
              <Switch checked={grouping === 'traits'} onCheckedChange={(v) => setGv((g) => ({ ...g, grouping: v ? 'traits' : 'links' }))} />
            </label>
            {grouping === 'traits' && (
              <div className="mt-2 mb-1 flex flex-col gap-1.5 border-l-2 border-muted pl-3">
                {TRAITS.map((t) => (
                  <label key={t.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{t.label}</span>
                    <Switch
                      size="sm"
                      checked={!traitsOff.includes(t.key)}
                      onCheckedChange={(v) => setGv((g) => ({ ...g, traitsOff: v ? (g.traitsOff ?? []).filter((x) => x !== t.key) : [...(g.traitsOff ?? []), t.key] }))}
                    />
                  </label>
                ))}
              </div>
            )}
            <p className="mt-3 mb-1.5 text-xs font-medium text-muted-foreground">Verbindungen</p>
            <div className="grid min-w-0 grid-cols-1 gap-1.5">
              {liveCategories(doc).map((c) => (
                <div key={c.id} className="flex min-w-0 items-center gap-2 text-sm">
                  <Dot color={modeOf(c.id) === 'prominent' ? c.color : c.muted} />
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  <div className="inline-flex shrink-0 rounded-md bg-muted p-0.5 text-xs">
                    {(['hidden', 'normal', 'prominent'] as CatMode[]).map((m) => (
                      <button
                        key={m}
                        className={cn('rounded px-1.5 py-1 text-muted-foreground', modeOf(c.id) === m && 'bg-background text-foreground shadow-xs')}
                        onClick={() => setGv((g) => ({ ...g, cats: { ...g.cats, [c.id]: m } }))}
                      >
                        {m === 'hidden' ? 'Aus' : m === 'normal' ? 'Normal' : 'Hervor'}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <div
        className={controlColumn}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Button variant="ghost" size="icon" className="rounded-none" title="Vergrößern" onClick={() => zoomAt(1.25)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Verkleinern" onClick={() => zoomAt(0.8)}>
          <Minus />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Mich finden" onClick={showMe}>
          <LocateFixed />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Alle Personen zeigen" onClick={() => setView(() => fitView([...st.nodes.values()], st.size.w, st.size.h, st.groups))}>
          <Users />
        </Button>
      </div>
    </div>
    </PersonContextMenu>
  )
})
