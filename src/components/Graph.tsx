import type { Simulation } from 'd3-force'
import { Building2, Eye, Maximize, Minus, PanelLeftOpen, Plus, UserPlus } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import type { PresenceState } from '@/hooks/useY'
import { addressMatchIds } from '@/model/addressSearch'
import { textOn } from '@/model/colors'
import { filteredIds, filteredLinks } from '@/model/filter'
import { categoryOf, createThing, currentPhoto, dirRelative, displayName, getThing, initials, kindOf, liveCategories, pairKey, personSubInfo, type Link } from '@/model/ops'
import { getRoots, KIND, type Direction } from '@/model/schema'
import { adjacency, shortestPath } from '@/model/stats'
import { cn } from '@/lib/utils'
import { Dot } from './Categories'
import { StatsButton } from './Stats'
import { buildLayout, configure, fitView, newSimulation, radius, settle, untangle, type LayoutEdge, type LayoutNode } from './graphLayout'

type Node = LayoutNode
type Edge = LayoutEdge
/** One drawn line per category between two nodes (direction relative to a → b). */
type Line = { category: string; color: string; label: string; dir: Direction }

// ------------------------------------------------------------------ view settings (this browser only)

export type CatMode = 'hidden' | 'normal' | 'prominent'
type GraphView = { cats: Record<string, CatMode>; v?: number }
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

// ------------------------------------------------------------------ animation

/** displayed (animated) values; they follow their targets a bit every frame */
type NA = { x: number; y: number; s: number; o: number }
type EA = { w: number; o: number; open: number }
const ease = (cur: number, target: number, f: number) => (Math.abs(target - cur) < 0.002 ? target : cur + (target - cur) * f)

function NodeShape({ id, r, org, label }: { id: string; r: number; org: boolean; label: string }) {
  const { doc } = useApp()
  const t = getThing(doc, id)
  const src = usePhotoSrc(currentPhoto(t))
  const corner = r * 0.45
  return (
    <>
      <clipPath id={`clip-${id}`}>{org ? <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={corner} /> : <circle r={r} />}</clipPath>
      {org ? (
        <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={corner} fill={src ? 'white' : 'url(#grad-org)'} className={src ? 'stroke-zinc-300' : undefined} strokeWidth={1} />
      ) : (
        <circle r={r} fill="url(#grad-person)" />
      )}
      {src ? (
        <image
          href={src}
          x={org ? -r * 0.85 : -r}
          y={org ? -r * 0.85 : -r}
          width={org ? r * 1.7 : r * 2}
          height={org ? r * 1.7 : r * 2}
          clipPath={org ? undefined : `url(#clip-${id})`}
          preserveAspectRatio={org ? 'xMidYMid meet' : 'xMidYMid slice'}
        />
      ) : (
        <text textAnchor="middle" dy="0.35em" className="pointer-events-none fill-white font-semibold" style={{ fontSize: r * 0.75 }}>
          {initials(t)}
        </text>
      )}
      <title>{label}</title>
    </>
  )
}

/** Merge links of one pair per category; direction becomes 'both' if both ways exist. */
function linesFor(doc: Parameters<typeof categoryOf>[0], a: string, links: Link[], mode: (cat: string) => CatMode): Line[] {
  const by = new Map<string, Set<Direction>>()
  for (const l of links) by.set(l.category, new Set([...(by.get(l.category) ?? []), dirRelative(l, a)]))
  return [...by.entries()].map(([category, dirs]) => {
    const c = categoryOf(doc, category)
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    return { category, color: mode(category) === 'prominent' ? c.color : c.muted, label: c.label, dir }
  })
}

/**
 * The network. Layout in graphLayout.ts (deterministic, groups get their own areas).
 * - selecting or hovering emphasises the node, its neighbours and the lines between them;
 *   with several selected, the network between them. Everything else steps back.
 * - sizes, line widths, splitting of bundles and new nodes are animated
 * - Apple-style input: scroll/two-finger swipe pans, pinch (trackpad or touch) zooms,
 *   dragging a node moves it, dragging the background pans
 * - zooming in keeps lines and names at the same size on screen
 */
export function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, selection, clickThing, select, filter, setFilter, listOpen, setListOpen } = useApp()
  const { things, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const sizeRef = useRef(size)
  sizeRef.current = size
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [, setTick] = useState(0)
  const sim = useRef<Simulation<Node, Edge> | null>(null)
  const nodesRef = useRef<Map<string, Node>>(new Map())
  const [edges, setEdges] = useState<Edge[]>([])
  const [hover, setHover] = useState<{ node?: string; pair?: string } | null>(null)
  const [gv, setGv] = useState<GraphView>(loadView)
  useEffect(() => {
    try {
      localStorage.setItem('graphView', JSON.stringify(gv))
    } catch {
      /* ignore */
    }
  }, [gv])
  const modeOf = (cat: string): CatMode => gv.cats[cat] ?? 'prominent'

  const nodeIds = filteredIds(doc, filter, { graph: true })
  const visible = new Set(nodeIds)
  const pairs = new Map<string, { a: string; b: string; links: Link[] }>()
  for (const l of filteredLinks(doc, filter)) {
    if (!visible.has(l.from) || !visible.has(l.to) || modeOf(l.category) === 'hidden') continue
    const key = pairKey(l.from, l.to)
    const [a, b] = key.split('|')
    const p = pairs.get(key) ?? { a, b, links: [] }
    p.links.push(l)
    pairs.set(key, p)
  }
  const lineMap = new Map([...pairs.entries()].map(([key, p]) => [key, linesFor(doc, p.a, p.links, modeOf)]))
  const degree = new Map<string, number>()
  for (const p of pairs.values()) for (const id of [p.a, p.b]) degree.set(id, (degree.get(id) ?? 0) + 1)
  const signature = nodeIds.map((id) => id + (core.has(id) ? '*' : '')).join(',') + '|' + [...pairs.keys()].join(',')

  useEffect(() => {
    const el = containerRef.current!
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fitted = useRef(false)
  useEffect(() => {
    if (!sim.current) sim.current = newSimulation().on('tick', () => setTick((t) => t + 1))
    const { nodes, edges: es, fresh } = buildLayout(
      nodeIds,
      (id) => ({ core: core.has(id), org: kindOf(things.get(id)) === KIND.org, label: displayName(things.get(id)), degree: degree.get(id) ?? 0 }),
      [...pairs.entries()].map(([key, p]) => ({ key, a: p.a, b: p.b, weight: lineMap.get(key)?.length ?? 1 })),
      nodesRef.current,
    )
    nodesRef.current = nodes
    const s = sim.current
    configure(s, [...nodes.values()], es)
    settle(s, fitted.current ? (fresh ? 0.5 : 0.25) : 1)
    untangle([...nodes.values()], es)
    setEdges(es)
    setTick((t) => t + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  useEffect(() => {
    if (fitted.current || !nodesRef.current.size || size.w < 50) return
    fitted.current = true
    setView(fitView([...nodesRef.current.values()], size.w, size.h))
  }, [size, edges])

  useEffect(() => () => void sim.current?.stop(), [])

  // ---------------------------------------------------------------- input
  const zoomAt = (factor: number, mx = 0, my = 0) =>
    setView((v) => {
      const k = Math.min(4, Math.max(0.15, v.k * factor))
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }
    })
  const local = (clientX: number, clientY: number) => {
    const r = containerRef.current!.getBoundingClientRect()
    return { x: clientX - r.left - sizeRef.current.w / 2, y: clientY - r.top - sizeRef.current.h / 2 }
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

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const hit = useRef<{ node?: string; pair?: string } | null>(null)
  const drag = useRef<{ kind: 'pan' | 'node' | 'pinch'; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean; d0?: number; m0?: { x: number; y: number }; v0?: typeof view } | null>(null)
  const toGraph = (clientX: number, clientY: number) => {
    const p = local(clientX, clientY)
    return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k }
  }
  const pinchInfo = () => {
    const [a, b] = [...pointers.current.values()]
    return { d: Math.hypot(a.x - b.x, a.y - b.y), m: local((a.x + b.x) / 2, (a.y + b.y) / 2) }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    containerRef.current!.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const { d, m } = pinchInfo()
      if (drag.current?.kind === 'node') {
        const n = nodesRef.current.get(drag.current.id!)
        if (n) (n.fx = null), (n.fy = null)
      }
      drag.current = { kind: 'pinch', sx: 0, sy: 0, ox: 0, oy: 0, moved: true, d0: d, m0: m, v0: view }
      return
    }
    const h = hit.current
    hit.current = null
    if (h?.node) {
      const n = nodesRef.current.get(h.node)!
      drag.current = { kind: 'node', id: h.node, sx: e.clientX, sy: e.clientY, ox: n.x ?? 0, oy: n.y ?? 0, moved: false }
    } else drag.current = { kind: 'pan', id: h?.pair, sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (!d) return
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) return
      const { d: dist, m } = pinchInfo()
      const v0 = d.v0!
      const k = Math.min(4, Math.max(0.15, (v0.k * dist) / d.d0!))
      setView({ k, x: m.x - ((d.m0!.x - v0.x) * k) / v0.k, y: m.y - ((d.m0!.y - v0.y) * k) / v0.k })
      return
    }
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true
    if (d.kind === 'pan') {
      if (d.moved) setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }))
    } else if (d.moved) {
      const n = nodesRef.current.get(d.id!)!
      const p = toGraph(e.clientX, e.clientY)
      n.fx = p.x
      n.fy = p.y
      sim.current?.alphaTarget(0.2).restart()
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
      const n = nodesRef.current.get(d.id!)!
      n.fx = null
      n.fy = null
      sim.current?.alphaTarget(0)
      if (d.moved) setTimeout(() => sim.current?.stop(), 1200)
      else clickThing(d.id!, e.metaKey || e.ctrlKey || e.shiftKey)
    } else if (!d.moved) {
      if (d.id) {
        const [a, b] = d.id.split('|')
        select({ kind: 'pair', a, b })
      } else select({ kind: 'none' })
    }
  }

  // ---------------------------------------------------------------- emphasis (selection / hover)
  const selectedIds = selection.kind === 'things' ? selection.ids : []
  const expanded = selection.kind === 'pair' ? pairKey(selection.a, selection.b) : null
  const emphasis = useMemo(() => {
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
    if (selection.kind === 'pair') {
      const key = pairKey(selection.a, selection.b)
      return { primary: new Set([selection.a, selection.b]), nodes: new Set([selection.a, selection.b]), edges: new Set([key]) }
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, selection, signature])

  // ---------------------------------------------------------------- animated values
  const anim = useRef({ nodes: new Map<string, NA>(), edges: new Map<string, EA>() })
  const targets = useRef({ nodes: new Map<string, NA>(), edges: new Map<string, EA>() })
  const tn = new Map<string, NA>()
  for (const n of nodesRef.current.values()) {
    const s = !emphasis ? 1 : emphasis.primary.has(n.id) ? 1.4 : emphasis.nodes.has(n.id) ? 1.18 : 0.78
    const o = !emphasis || emphasis.nodes.has(n.id) ? 1 : 0.35
    tn.set(n.id, { x: n.x ?? 0, y: n.y ?? 0, s, o })
  }
  const te = new Map<string, EA>()
  for (const e of edges) {
    const on = emphasis?.edges.has(e.key)
    te.set(e.key, { w: !emphasis ? 1 : on ? 1.9 : 0.6, o: !emphasis ? 0.85 : on ? 1 : 0.18, open: expanded === e.key ? 1 : 0 })
  }
  targets.current = { nodes: tn, edges: te }
  // new entries start invisible (new nodes grow from nothing)
  for (const [id, t] of tn) if (!anim.current.nodes.has(id)) anim.current.nodes.set(id, { ...t, s: 0, o: 0 })
  for (const [key, t] of te) if (!anim.current.edges.has(key)) anim.current.edges.set(key, { ...t, o: 0 })

  const [, setFrame] = useState(0)
  const raf = useRef(0)
  useLayoutEffect(() => {
    if (raf.current) return
    const step = () => {
      raf.current = 0
      const { nodes: tn, edges: te } = targets.current
      const a = anim.current
      let moving = false
      for (const [id, cur] of a.nodes) {
        const t = tn.get(id)
        if (!t) {
          a.nodes.delete(id)
          continue
        }
        const next = { x: ease(cur.x, t.x, 0.35), y: ease(cur.y, t.y, 0.35), s: ease(cur.s, t.s, 0.22), o: ease(cur.o, t.o, 0.22) }
        if (next.x !== t.x || next.y !== t.y || next.s !== t.s || next.o !== t.o) moving = true
        a.nodes.set(id, next)
      }
      for (const [key, cur] of a.edges) {
        const t = te.get(key)
        if (!t) {
          a.edges.delete(key)
          continue
        }
        const next = { w: ease(cur.w, t.w, 0.22), o: ease(cur.o, t.o, 0.22), open: ease(cur.open, t.open, 0.2) }
        if (next.w !== t.w || next.o !== t.o || next.open !== t.open) moving = true
        a.edges.set(key, next)
      }
      if (moving) {
        setFrame((f) => f + 1)
        raf.current = requestAnimationFrame(step)
      }
    }
    raf.current = requestAnimationFrame(step)
  })
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      raf.current = 0
    },
    [],
  )

  const focusColor = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of presence) if (s.focus && s.user) m.set(s.focus, s.user.color)
    return m
  }, [presence])
  const colors = [...new Set([...lineMap.values()].flat().map((l) => l.color))]
  const markerId = (color: string) => `arr-${color.replace(/[^a-z0-9]/gi, '')}`

  const nodes = [...nodesRef.current.values()]
  const k = view.k
  const screen = 1 / Math.max(k, 1) // lines, names, rings: constant on screen above 100 %
  const lineW = Math.max(2 * screen, 1 / k)
  const nodeScale = Math.min(1, 1 / Math.sqrt(k))
  const showNames = k >= 0.45
  const disp = (id: string): NA => anim.current.nodes.get(id) ?? { x: 0, y: 0, ...targets.current.nodes.get(id), s: 1, o: 1 }
  const rOf = (n: Node) => radius(n) * nodeScale * disp(n.id).s
  const mouse = (e: React.PointerEvent) => e.pointerType === 'mouse'

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none overflow-hidden bg-muted/30 select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <svg width={size.w} height={size.h} className="absolute inset-0">
        <defs>
          <linearGradient id="grad-person" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-zinc-300, #d4d4d8)" />
            <stop offset="1" stopColor="var(--color-zinc-500, #71717a)" />
          </linearGradient>
          <linearGradient id="grad-org" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-slate-400, #94a3b8)" />
            <stop offset="1" stopColor="var(--color-slate-600, #475569)" />
          </linearGradient>
          {colors.map((c) => (
            <marker key={c} id={markerId(c)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse" markerUnits="strokeWidth">
              <path d="M0,0 L10,5 L0,10 z" fill={c} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${size.w / 2 + view.x},${size.h / 2 + view.y}) scale(${k})`}>
          {edges.map((e) => {
            const sN = e.source as Node, tN = e.target as Node
            if (typeof sN !== 'object' || typeof tN !== 'object') return null
            const s = disp(sN.id), t = disp(tN.id)
            const ea = anim.current.edges.get(e.key) ?? { w: 1, o: 0.85, open: 0 }
            const lines = lineMap.get(e.key) ?? []
            const dx = t.x - s.x, dy = t.y - s.y
            const len = Math.hypot(dx, dy) || 1
            const ux = dx / len, uy = dy / len
            const nx = -uy, ny = ux
            // closed: tight parallel bundle; open: arcs whose ends stay together and spread in the middle
            const apart = (3 + ea.open * 26) * screen
            const rs = rOf(sN) + 3 * screen, rt = rOf(tN) + 3 * screen
            const angle = (Math.atan2(dy, dx) * 180) / Math.PI
            const readable = angle > 90 || angle < -90 ? angle + 180 : angle
            return (
              <g
                key={e.key}
                className="cursor-pointer"
                opacity={ea.o}
                onPointerDown={() => (hit.current = { pair: e.key })}
                onPointerEnter={(ev) => mouse(ev) && setHover({ pair: e.key })}
                onPointerLeave={(ev) => mouse(ev) && setHover(null)}
              >
                <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="transparent" strokeWidth={lines.length * apart + 14 / k} />
                {lines.map((ln, i) => {
                  const off = (i - (lines.length - 1) / 2) * apart
                  const endOff = (i - (lines.length - 1) / 2) * 3 * screen * (1 - ea.open)
                  const x1 = s.x + ux * rs + nx * endOff, y1 = s.y + uy * rs + ny * endOff
                  const x2 = t.x - ux * rt + nx * endOff, y2 = t.y - uy * rt + ny * endOff
                  // quadratic curve whose middle sits at `off`
                  const cx = (x1 + x2) / 2 + nx * (2 * off - endOff), cy = (y1 + y2) / 2 + ny * (2 * off - endOff)
                  const toB = ln.dir === 'ab' || ln.dir === 'both'
                  const toA = ln.dir === 'ba' || ln.dir === 'both'
                  const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2, my = 0.25 * y1 + 0.5 * cy + 0.25 * y2
                  const fs = 10 * screen
                  const bw = ln.label.length * fs * 0.58 + 12 * screen
                  return (
                    <g key={ln.category}>
                      <path
                        d={`M${x1},${y1} Q${cx},${cy} ${x2},${y2}`}
                        fill="none"
                        stroke={ln.color}
                        strokeWidth={lineW * ea.w * (1 + ea.open * 0.25)}
                        markerEnd={toB ? `url(#${markerId(ln.color)})` : undefined}
                        markerStart={toA ? `url(#${markerId(ln.color)})` : undefined}
                      />
                      {ea.open > 0.05 && (
                        <g transform={`translate(${mx},${my}) rotate(${readable})`} opacity={ea.open} className="pointer-events-none">
                          <rect x={-bw / 2} y={-fs * 0.85} width={bw} height={fs * 1.7} rx={fs * 0.85} fill={ln.color} />
                          <text textAnchor="middle" dy="0.35em" className="font-medium" style={{ fontSize: fs }} fill={textOn(ln.color)}>
                            {ln.label}
                          </text>
                        </g>
                      )}
                    </g>
                  )
                })}
              </g>
            )
          })}
          {nodes.map((n) => {
            const d = disp(n.id)
            const sel = selectedIds.includes(n.id)
            const other = focusColor.get(n.id)
            const r = rOf(n)
            const t = things.get(n.id)
            const name = displayName(t)
            const hint = personSubInfo(doc, n.id, t, 'short')
            const emph = emphasis?.nodes.has(n.id)
            const ring = (pad: number, props: React.SVGProps<SVGRectElement & SVGCircleElement>) =>
              n.org ? <rect x={-r - pad} y={-r - pad} width={(r + pad) * 2} height={(r + pad) * 2} rx={(r + pad) * 0.45} {...props} /> : <circle r={r + pad} {...props} />
            return (
              <g
                key={n.id}
                transform={`translate(${d.x},${d.y})`}
                opacity={d.o}
                className="cursor-pointer"
                onPointerDown={() => (hit.current = { node: n.id })}
                onPointerEnter={(ev) => mouse(ev) && setHover({ node: n.id })}
                onPointerLeave={(ev) => mouse(ev) && setHover(null)}
              >
                {other && ring(7 * screen, { fill: 'none', stroke: other, strokeWidth: 3 * screen, strokeDasharray: `${4 * screen} ${3 * screen}` })}
                {sel && ring(4 * screen, { fill: 'none', stroke: '#2563eb', strokeWidth: 3 * screen })}
                <NodeShape id={n.id} r={r} org={n.org} label={name} />
                {(showNames || n.core || sel || emph) && (
                  <text
                    textAnchor="middle"
                    y={r + 15 * screen}
                    className={cn('pointer-events-none fill-foreground', emph && 'font-semibold')}
                    style={{ fontSize: 12 * screen }}
                    paintOrder="stroke"
                    stroke="white"
                    strokeWidth={3 * screen}
                  >
                    {name}
                    {hint && (
                      <tspan x={0} dy={13 * screen} className="fill-muted-foreground font-normal" style={{ fontSize: 10 * screen }}>
                        {hint}
                      </tspan>
                    )}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      </svg>
      {nodes.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {filter.categories.length || filter.coreOnly ? 'Keine Treffer für den Filter.' : 'Noch keine Kontakte.'}
        </p>
      )}
      <div className="absolute top-3 right-3 left-3 flex flex-wrap gap-2 [&>*]:pointer-events-auto pointer-events-none" style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }} onPointerDown={(e) => e.stopPropagation()}>
        {!listOpen && (
          <Button variant="outline" className="h-10 bg-background shadow-sm" onClick={() => setListOpen(true)}>
            <PanelLeftOpen /> Kontakte
          </Button>
        )}
        <Popover>
          <PopoverTrigger render={<Button variant="outline" className="h-10 bg-background shadow-sm" />}>
            <Eye /> Ansicht
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[26rem] max-w-[calc(100vw-1.5rem)] p-3">
            <p className="mb-1 text-sm font-medium">Ansicht</p>
            <p className="mb-3 text-xs text-muted-foreground">Gilt nur in diesem Browser.</p>
            <label className="mb-3 flex items-center justify-between gap-2 text-sm">
              Organisationen anzeigen
              <Switch checked={filter.showOrgs} onCheckedChange={(v) => setFilter({ ...filter, showOrgs: v })} />
            </label>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Verbindungen</p>
            <div className="grid max-h-[50vh] min-w-0 grid-cols-1 gap-1.5 overflow-x-hidden overflow-y-auto">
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
        <StatsButton />
      </div>
      <div
        className="absolute bottom-3 left-3 flex flex-col overflow-hidden rounded-lg bg-background shadow-sm ring-1 ring-foreground/10"
        style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Button variant="ghost" size="icon" className="rounded-none" title="Vergrößern" onClick={() => zoomAt(1.25)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Verkleinern" onClick={() => zoomAt(0.8)}>
          <Minus />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title="Alles zeigen" onClick={() => setView(fitView(nodes, size.w, size.h))}>
          <Maximize />
        </Button>
      </div>
      {!listOpen && <CreateButtons />}
    </div>
  )
}

/**
 * Round buttons at the bottom while the list is hidden: a new person, or a new organisation
 * (only while organisations are shown in the graph – otherwise they are added from a person).
 */
function CreateButtons() {
  const { doc, user, filter, setView, select } = useApp()
  const create = (kind: string) => {
    const id = createThing(doc, user, kind)
    setView('all')
    select({ kind: 'things', ids: [id] })
  }
  const cls = 'h-12 rounded-full px-5 text-base shadow-lg'
  return (
    <div
      className="pointer-events-none absolute right-3 left-16 flex flex-wrap-reverse justify-end gap-2 [&>*]:pointer-events-auto"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {filter.showOrgs && (
        <Button className={cls} onClick={() => create(KIND.org)}>
          <Building2 className="size-5" /> Neue Organisation
        </Button>
      )}
      <Button className={cls} onClick={() => create(KIND.person)}>
        <UserPlus className="size-5" /> Neue Person
      </Button>
    </div>
  )
}
