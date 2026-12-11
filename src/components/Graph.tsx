import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { displayName, isDeleted, liveConnections } from '@/model/ops'
import { getRoots, RELATED_BY_KEY } from '@/model/schema'

type Node = SimulationNodeDatum & { id: string; core: boolean }
type Link = { id: string; source: Node | string; target: Node | string; color: string }

/**
 * Force layout: connections are springs, core members are pulled strongly to the centre,
 * everyone else only weakly. Positions are computed, never stored.
 */
export function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, selection, clickPerson, select } = useApp()
  const { persons, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [, setTick] = useState(0)
  const sim = useRef<Simulation<Node, Link> | null>(null)
  const nodesRef = useRef<Map<string, Node>>(new Map())
  const [links, setLinks] = useState<Link[]>([])

  // structural signature: only restart the simulation when people/connections/core change
  const conns = liveConnections(doc)
  const liveIds = [...persons.entries()].filter(([, p]) => !isDeleted(p)).map(([id]) => id)
  const signature =
    liveIds.map((id) => id + (core.has(id) ? '*' : '')).join(',') +
    '|' +
    conns.map(([cid, c]) => `${cid}:${[...((c.get('types') as Y.Map<boolean>)?.keys() ?? [])][0] ?? ''}`).join(',')

  useEffect(() => {
    const el = containerRef.current!
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!sim.current) {
      sim.current = forceSimulation<Node, Link>()
        .force('charge', forceManyBody().strength(-260))
        .force('collide', forceCollide(34))
        .on('tick', () => setTick((t) => t + 1))
    }
    const old = nodesRef.current
    const next = new Map<string, Node>()
    for (const id of liveIds) {
      const prev = old.get(id)
      next.set(id, prev ? { ...prev, core: core.has(id) } : { id, core: core.has(id), x: Math.random() * 40 - 20, y: Math.random() * 40 - 20 })
    }
    nodesRef.current = next
    const ls: Link[] = conns.map(([cid, c]) => {
      const first = [...((c.get('types') as Y.Map<boolean>)?.keys() ?? [])][0]
      return { id: cid, source: c.get('a') as string, target: c.get('b') as string, color: RELATED_BY_KEY[first]?.color ?? '#94a3b8' }
    })
    const s = sim.current
    s.nodes([...next.values()])
    s.force('link', forceLink<Node, Link>(ls).id((d) => d.id).distance(110).strength(0.35))
    s.force('x', forceX<Node>(0).strength((d) => (d.core ? 0.35 : 0.04)))
    s.force('y', forceY<Node>(0).strength((d) => (d.core ? 0.35 : 0.04)))
    s.alpha(0.6).restart()
    setLinks(ls)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  useEffect(() => () => void sim.current?.stop(), [])

  // --- interaction: pan, zoom, drag ---
  const drag = useRef<{ kind: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null)
  const toGraph = (clientX: number, clientY: number) => {
    const r = containerRef.current!.getBoundingClientRect()
    return { x: (clientX - r.left - size.w / 2 - view.x) / view.k, y: (clientY - r.top - size.h / 2 - view.y) / view.k }
  }
  const onPointerDown = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    if (id) {
      const n = nodesRef.current.get(id)!
      drag.current = { kind: 'node', id, sx: e.clientX, sy: e.clientY, ox: n.x ?? 0, oy: n.y ?? 0, moved: false }
    } else {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false }
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }))
    else if (d.moved) {
      const n = nodesRef.current.get(d.id!)!
      const p = toGraph(e.clientX, e.clientY)
      n.fx = p.x
      n.fy = p.y
      sim.current?.alphaTarget(0.3).restart()
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.kind === 'node') {
      const n = nodesRef.current.get(d.id!)!
      n.fx = null
      n.fy = null
      sim.current?.alphaTarget(0)
      if (!d.moved) clickPerson(d.id!, e.metaKey || e.ctrlKey || e.shiftKey)
    } else if (!d.moved) select({ kind: 'none' })
  }
  const onWheel = (e: React.WheelEvent) => {
    const r = containerRef.current!.getBoundingClientRect()
    const mx = e.clientX - r.left - size.w / 2, my = e.clientY - r.top - size.h / 2
    setView((v) => {
      const k = Math.min(3, Math.max(0.2, v.k * Math.exp(-e.deltaY * 0.0015)))
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }
    })
  }

  const selectedIds = selection.kind === 'persons' ? selection.ids : []
  const selectedConn = selection.kind === 'connection' ? selection.id : null
  const focusColor = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of presence) if (s.focus && s.user) m.set(s.focus, s.user.color)
    return m
  }, [presence])

  const nodes = [...nodesRef.current.values()]
  return (
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none overflow-hidden bg-muted/30 select-none"
      onPointerDown={(e) => onPointerDown(e)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
    >
      <svg width={size.w} height={size.h} className="absolute inset-0">
        <g transform={`translate(${size.w / 2 + view.x},${size.h / 2 + view.y}) scale(${view.k})`}>
          {links.map((l) => {
            const s = l.source as Node, t = l.target as Node
            if (typeof s !== 'object' || typeof t !== 'object') return null
            const active = selectedConn === l.id
            return (
              <g key={l.id} className="cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={() => select({ kind: 'connection', id: l.id })}>
                <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="transparent" strokeWidth={12} />
                <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke={l.color} strokeWidth={active ? 4 : 2} strokeOpacity={active ? 1 : 0.6} />
              </g>
            )
          })}
          {nodes.map((n) => {
            const sel = selectedIds.includes(n.id)
            const other = focusColor.get(n.id)
            const r = n.core ? 22 : 14
            const name = displayName(persons.get(n.id))
            return (
              <g key={n.id} transform={`translate(${n.x ?? 0},${n.y ?? 0})`} className="cursor-pointer" onPointerDown={(e) => onPointerDown(e, n.id)}>
                {other && <circle r={r + 7} fill="none" stroke={other} strokeWidth={3} strokeDasharray="4 3" />}
                <circle r={r} className={n.core ? 'fill-foreground' : 'fill-background'} stroke={sel ? '#2563eb' : 'currentColor'} strokeWidth={sel ? 4 : 1.5} />
                <text textAnchor="middle" dy="0.35em" className={n.core ? 'fill-background text-xs font-semibold' : 'fill-foreground text-[10px] font-semibold'}>
                  {name.slice(0, 1).toUpperCase()}
                </text>
                <text textAnchor="middle" y={r + 14} className="fill-foreground text-xs" paintOrder="stroke" stroke="white" strokeWidth={3}>
                  {name}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 left-2 text-xs text-muted-foreground">
        Ziehen = verschieben · Mausrad = zoomen · Klick auf Linie = Verbindung bearbeiten
      </div>
    </div>
  )
}
