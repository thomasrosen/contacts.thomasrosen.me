import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force'
import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import type { PresenceState } from '@/hooks/useY'
import { filteredConnections, filteredPersonIds } from '@/model/filter'
import { categoryOf, currentPhoto, displayName, initials } from '@/model/ops'
import { getRoots, type Direction } from '@/model/schema'

type Node = SimulationNodeDatum & { id: string; core: boolean }
type Link = { id: string; source: Node | string; target: Node | string }
/** One drawn line per category between two people. */
type Line = { category: string; color: string; label: string; dir: Direction }

const radius = (core: boolean) => (core ? 24 : 16)

function NodeDisc({ id, r, core, label }: { id: string; r: number; core: boolean; label: string }) {
  const { doc } = useApp()
  const p = getRoots(doc).persons.get(id)
  const src = usePhotoSrc(currentPhoto(p))
  return (
    <>
      <clipPath id={`clip-${id}`}>
        <circle r={r} />
      </clipPath>
      <circle r={r} className={core ? 'fill-zinc-700' : 'fill-zinc-400'} />
      {src ? (
        <image href={src} x={-r} y={-r} width={r * 2} height={r * 2} clipPath={`url(#clip-${id})`} preserveAspectRatio="xMidYMid slice" />
      ) : (
        <text textAnchor="middle" dy="0.35em" className="pointer-events-none fill-white font-semibold" style={{ fontSize: r * 0.75 }}>
          {initials(p)}
        </text>
      )}
      <title>{label}</title>
    </>
  )
}

/** Merge relations per category; direction becomes 'both' if both ways exist. */
function linesFor(doc: Parameters<typeof categoryOf>[0], relations: [string, import('@/model/schema').YRelation][]): Line[] {
  const by = new Map<string, Set<Direction>>()
  for (const [, r] of relations) {
    const cat = r.get('category') as string
    by.set(cat, new Set([...(by.get(cat) ?? []), r.get('dir') as Direction]))
  }
  return [...by.entries()].map(([category, dirs]) => {
    const c = categoryOf(doc, category)
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    return { category, color: c.color, label: c.label, dir }
  })
}

/**
 * Force layout: connections are springs, core members are pulled strongly to the centre,
 * everyone else only weakly. Positions are computed, never stored.
 */
export function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, selection, clickPerson, select, filter } = useApp()
  const { persons, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [, setTick] = useState(0)
  const sim = useRef<Simulation<Node, Link> | null>(null)
  const nodesRef = useRef<Map<string, Node>>(new Map())
  const [links, setLinks] = useState<Link[]>([])

  const nodeIds = filteredPersonIds(doc, filter)
  const visible = new Set(nodeIds)
  const conns = filteredConnections(doc, filter).filter(({ c }) => visible.has(c.get('a') as string) && visible.has(c.get('b') as string))
  const lineMap = new Map(conns.map(({ id, relations }) => [id, linesFor(doc, relations)]))
  const signature = nodeIds.map((id) => id + (core.has(id) ? '*' : '')).join(',') + '|' + conns.map(({ id }) => id).join(',')

  useEffect(() => {
    const el = containerRef.current!
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!sim.current) {
      sim.current = forceSimulation<Node, Link>()
        .force('charge', forceManyBody().strength(-420))
        .force('collide', forceCollide<Node>((d) => radius(d.core) + 18))
        .on('tick', () => setTick((t) => t + 1))
    }
    const old = nodesRef.current
    const next = new Map<string, Node>()
    for (const id of nodeIds) {
      const prev = old.get(id)
      next.set(id, prev ? { ...prev, core: core.has(id) } : { id, core: core.has(id), x: Math.random() * 60 - 30, y: Math.random() * 60 - 30 })
    }
    nodesRef.current = next
    const ls: Link[] = conns.map(({ id, c }) => ({ id, source: c.get('a') as string, target: c.get('b') as string }))
    const s = sim.current
    s.nodes([...next.values()])
    s.force('link', forceLink<Node, Link>(ls).id((d) => d.id).distance((l) => 110 + 14 * (lineMap.get(l.id)?.length ?? 1)).strength(0.3))
    s.force('x', forceX<Node>(0).strength((d) => (d.core ? 0.2 : 0.04)))
    s.force('y', forceY<Node>(0).strength((d) => (d.core ? 0.2 : 0.04)))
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
    } else drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false }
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
  const zoomAt = (factor: number, mx = 0, my = 0) =>
    setView((v) => {
      const k = Math.min(3, Math.max(0.2, v.k * factor))
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }
    })
  const onWheel = (e: React.WheelEvent) => {
    const r = containerRef.current!.getBoundingClientRect()
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - size.w / 2, e.clientY - r.top - size.h / 2)
  }

  const selectedIds = selection.kind === 'persons' ? selection.ids : []
  const expanded = selection.kind === 'connection' ? selection.id : null
  const focusColor = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of presence) if (s.focus && s.user) m.set(s.focus, s.user.color)
    return m
  }, [presence])
  const colors = [...new Set([...lineMap.values()].flat().map((l) => l.color))]
  const markerId = (color: string) => `arr-${color.replace(/[^a-z0-9]/gi, '')}`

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
        <defs>
          {colors.map((c) => (
            <marker key={c} id={markerId(c)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse" markerUnits="strokeWidth">
              <path d="M0,0 L10,5 L0,10 z" fill={c} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${size.w / 2 + view.x},${size.h / 2 + view.y}) scale(${view.k})`}>
          {links.map((l) => {
            const s = l.source as Node, t = l.target as Node
            if (typeof s !== 'object' || typeof t !== 'object' || s.x == null || t.x == null) return null
            const lines = lineMap.get(l.id) ?? []
            const open = expanded === l.id
            const dx = t.x! - s.x!, dy = t.y! - s.y!
            const len = Math.hypot(dx, dy) || 1
            const ux = dx / len, uy = dy / len
            const nx = -uy, ny = ux
            const spacing = open ? 18 : 3
            const rs = radius(s.core) + 3, rt = radius(t.core) + 3
            const angle = (Math.atan2(dy, dx) * 180) / Math.PI
            const readable = angle > 90 || angle < -90 ? angle + 180 : angle
            return (
              <g key={l.id} className="cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={() => select({ kind: 'connection', id: l.id })}>
                <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="transparent" strokeWidth={lines.length * spacing + 14} />
                {lines.map((ln, i) => {
                  const off = (i - (lines.length - 1) / 2) * spacing
                  const x1 = s.x! + ux * rs + nx * off, y1 = s.y! + uy * rs + ny * off
                  const x2 = t.x! - ux * rt + nx * off, y2 = t.y! - uy * rt + ny * off
                  const toB = ln.dir === 'ab' || ln.dir === 'both'
                  const toA = ln.dir === 'ba' || ln.dir === 'both'
                  return (
                    <g key={ln.category}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={ln.color}
                        strokeWidth={open ? 2.5 : 2}
                        strokeOpacity={open ? 1 : 0.85}
                        markerEnd={toB ? `url(#${markerId(ln.color)})` : undefined}
                        markerStart={toA ? `url(#${markerId(ln.color)})` : undefined}
                      />
                      {open && (
                        <text
                          transform={`translate(${(x1 + x2) / 2 + nx * 0},${(y1 + y2) / 2}) rotate(${readable})`}
                          dy={-4}
                          textAnchor="middle"
                          className="text-[10px] font-medium"
                          fill={ln.color}
                          paintOrder="stroke"
                          stroke="white"
                          strokeWidth={3}
                        >
                          {ln.label}
                        </text>
                      )}
                    </g>
                  )
                })}
              </g>
            )
          })}
          {nodes.map((n) => {
            const sel = selectedIds.includes(n.id)
            const other = focusColor.get(n.id)
            const r = radius(n.core)
            const name = displayName(persons.get(n.id))
            return (
              <g key={n.id} transform={`translate(${n.x ?? 0},${n.y ?? 0})`} className="cursor-pointer" onPointerDown={(e) => onPointerDown(e, n.id)}>
                {other && <circle r={r + 7} fill="none" stroke={other} strokeWidth={3} strokeDasharray="4 3" />}
                {sel && <circle r={r + 4} fill="none" stroke="#2563eb" strokeWidth={3} />}
                <NodeDisc id={n.id} r={r} core={n.core} label={name} />
                <text textAnchor="middle" y={r + 14} className="pointer-events-none fill-foreground text-xs" paintOrder="stroke" stroke="white" strokeWidth={3}>
                  {name}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      {nodes.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {filter.query || filter.categories.length ? 'Keine Treffer für den Filter.' : 'Noch keine Kontakte.'}
        </p>
      )}
      <div className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-lg bg-background shadow-sm ring-1 ring-foreground/10" onPointerDown={(e) => e.stopPropagation()}>
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Vergrößern" onClick={() => zoomAt(1.25)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Verkleinern" onClick={() => zoomAt(0.8)}>
          <Minus />
        </Button>
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Ansicht zurücksetzen" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
          <Maximize />
        </Button>
      </div>
    </div>
  )
}
