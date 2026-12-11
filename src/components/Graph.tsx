import type { Simulation } from 'd3-force'
import { Maximize, Minus, PanelLeftOpen, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import type { PresenceState } from '@/hooks/useY'
import { filteredIds, filteredLinks } from '@/model/filter'
import { categoryOf, currentPhoto, dirRelative, displayName, getThing, initials, kindOf, pairKey, type Link } from '@/model/ops'
import { getRoots, KIND, type Direction } from '@/model/schema'
import { buildLayout, configure, fitView, newSimulation, radius, settle, type LayoutEdge, type LayoutNode } from './graphLayout'

type Node = LayoutNode
type Edge = LayoutEdge
/** One drawn line per category between two nodes (direction relative to a → b). */
type Line = { category: string; color: string; label: string; dir: Direction }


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
function linesFor(doc: Parameters<typeof categoryOf>[0], a: string, links: Link[]): Line[] {
  const by = new Map<string, Set<Direction>>()
  for (const l of links) by.set(l.category, new Set([...(by.get(l.category) ?? []), dirRelative(l, a)]))
  return [...by.entries()].map(([category, dirs]) => {
    const c = categoryOf(doc, category)
    const dir: Direction = dirs.has('both') || (dirs.has('ab') && dirs.has('ba')) ? 'both' : dirs.has('ab') ? 'ab' : 'ba'
    return { category, color: c.color, label: c.label, dir }
  })
}

/**
 * Force layout (see graphLayout.ts): deterministic, connected groups get their own area, core
 * members sit in the middle. Positions are computed, never stored.
 * Zooming in keeps lines and names at the same size on screen (and nodes grow only slowly),
 * so zooming in gives more overview instead of just bigger shapes.
 */
export function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, selection, clickThing, select, filter, listOpen, setListOpen } = useApp()
  const { things, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [, setTick] = useState(0)
  const sim = useRef<Simulation<Node, Edge> | null>(null)
  const nodesRef = useRef<Map<string, Node>>(new Map())
  const [edges, setEdges] = useState<Edge[]>([])

  const nodeIds = filteredIds(doc, filter, { graph: true })
  const visible = new Set(nodeIds)
  const pairs = new Map<string, { a: string; b: string; links: Link[] }>()
  for (const l of filteredLinks(doc, filter)) {
    if (!visible.has(l.from) || !visible.has(l.to)) continue
    const key = pairKey(l.from, l.to)
    const [a, b] = key.split('|')
    const p = pairs.get(key) ?? { a, b, links: [] }
    p.links.push(l)
    pairs.set(key, p)
  }
  const lineMap = new Map([...pairs.entries()].map(([key, p]) => [key, linesFor(doc, p.a, p.links)]))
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
      (id) => ({ core: core.has(id), org: kindOf(things.get(id)) === KIND.org, label: displayName(things.get(id)) }),
      [...pairs.entries()].map(([key, p]) => ({ key, a: p.a, b: p.b, weight: lineMap.get(key)?.length ?? 1 })),
      nodesRef.current,
    )
    nodesRef.current = nodes
    const s = sim.current
    configure(s, [...nodes.values()], es)
    // first time: full layout; later: only settle the changes, existing nodes stay roughly in place
    settle(s, fitted.current ? (fresh ? 0.5 : 0.25) : 1)
    setEdges(es)
    setTick((t) => t + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  // fit everything into view once the first layout and the real size are known
  useEffect(() => {
    if (fitted.current || !nodesRef.current.size || size.w < 50) return
    fitted.current = true
    setView(fitView([...nodesRef.current.values()], size.w, size.h))
  }, [size, edges])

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
      sim.current?.alphaTarget(0.2).restart()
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
      if (d.moved) setTimeout(() => sim.current?.stop(), 1200)
      if (!d.moved) clickThing(d.id!, e.metaKey || e.ctrlKey || e.shiftKey)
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

  const selectedIds = selection.kind === 'things' ? selection.ids : []
  const expanded = selection.kind === 'pair' ? pairKey(selection.a, selection.b) : null
  const focusColor = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of presence) if (s.focus && s.user) m.set(s.focus, s.user.color)
    return m
  }, [presence])
  const colors = [...new Set([...lineMap.values()].flat().map((l) => l.color))]
  const markerId = (color: string) => `arr-${color.replace(/[^a-z0-9]/gi, '')}`

  const nodes = [...nodesRef.current.values()]
  // sizes in graph units that stay (almost) constant on screen when zoomed in
  const k = view.k
  const screen = 1 / Math.max(k, 1) // lines, names, rings: constant on screen above 100 %
  const lineW = Math.max(2 * screen, 1 / k) // never thinner than 1px on screen
  const nodeScale = Math.min(1, 1 / Math.sqrt(k)) // nodes grow only with √zoom
  const rOf = (n: Node) => radius(n) * nodeScale
  const showNames = k >= 0.45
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
          {/* same gradients as the avatars in the list (ThingAvatar) */}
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
        <g transform={`translate(${size.w / 2 + view.x},${size.h / 2 + view.y}) scale(${view.k})`}>
          {edges.map((e) => {
            const s = e.source as Node, t = e.target as Node
            if (typeof s !== 'object' || typeof t !== 'object' || s.x == null || t.x == null) return null
            const lines = lineMap.get(e.key) ?? []
            const open = expanded === e.key
            const dx = t.x! - s.x!, dy = t.y! - s.y!
            const len = Math.hypot(dx, dy) || 1
            const ux = dx / len, uy = dy / len
            const nx = -uy, ny = ux
            const spacing = (open ? 18 : 3) * screen
            const rs = rOf(s) + 3 * screen, rt = rOf(t) + 3 * screen
            const angle = (Math.atan2(dy, dx) * 180) / Math.PI
            const readable = angle > 90 || angle < -90 ? angle + 180 : angle
            return (
              <g key={e.key} className="cursor-pointer" onPointerDown={(ev) => ev.stopPropagation()} onClick={() => select({ kind: 'pair', a: e.a, b: e.b })}>
                <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke="transparent" strokeWidth={lines.length * spacing + 14 / k} />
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
                        strokeWidth={open ? lineW * 1.25 : lineW}
                        strokeOpacity={open ? 1 : 0.85}
                        markerEnd={toB ? `url(#${markerId(ln.color)})` : undefined}
                        markerStart={toA ? `url(#${markerId(ln.color)})` : undefined}
                      />
                      {open && (
                        <text
                          transform={`translate(${(x1 + x2) / 2},${(y1 + y2) / 2}) rotate(${readable})`}
                          dy={-4 * screen}
                          textAnchor="middle"
                          className="font-medium"
                          style={{ fontSize: 10 * screen }}
                          fill={ln.color}
                          paintOrder="stroke"
                          stroke="white"
                          strokeWidth={3 * screen}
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
            const r = rOf(n)
            const name = displayName(things.get(n.id))
            const ring = (pad: number, props: React.SVGProps<SVGRectElement & SVGCircleElement>) =>
              n.org ? <rect x={-r - pad} y={-r - pad} width={(r + pad) * 2} height={(r + pad) * 2} rx={(r + pad) * 0.45} {...props} /> : <circle r={r + pad} {...props} />
            return (
              <g key={n.id} transform={`translate(${n.x ?? 0},${n.y ?? 0})`} className="cursor-pointer" onPointerDown={(e) => onPointerDown(e, n.id)}>
                {other && ring(7 * screen, { fill: 'none', stroke: other, strokeWidth: 3 * screen, strokeDasharray: `${4 * screen} ${3 * screen}` })}
                {sel && ring(4 * screen, { fill: 'none', stroke: '#2563eb', strokeWidth: 3 * screen })}
                <NodeShape id={n.id} r={r} org={n.org} label={name} />
                {(showNames || n.core || sel) && (
                  <text
                    textAnchor="middle"
                    y={r + 15 * screen}
                    className="pointer-events-none fill-foreground"
                    style={{ fontSize: 12 * screen }}
                    paintOrder="stroke"
                    stroke="white"
                    strokeWidth={3 * screen}
                  >
                    {name}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      </svg>
      {nodes.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          {filter.query || filter.categories.length || filter.coreOnly ? 'Keine Treffer für den Filter.' : 'Noch keine Kontakte.'}
        </p>
      )}
      {!listOpen && (
        <Button
          variant="outline"
          size="sm"
          className="absolute top-3 left-3 bg-background shadow-sm"
          style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setListOpen(true)}
        >
          <PanelLeftOpen /> Kontakte
        </Button>
      )}
      <div
        className="absolute bottom-3 left-3 flex flex-col overflow-hidden rounded-lg bg-background shadow-sm ring-1 ring-foreground/10"
        style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Vergrößern" onClick={() => zoomAt(1.25)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Verkleinern" onClick={() => zoomAt(0.8)}>
          <Minus />
        </Button>
        <Button variant="ghost" size="icon-sm" className="rounded-none" title="Alles zeigen" onClick={() => setView(fitView(nodes, size.w, size.h))}>
          <Maximize />
        </Button>
      </div>
    </div>
  )
}
