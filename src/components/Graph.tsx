import { AddItems } from '@/components/AddItems'
import { locale, tr } from '@/i18n'
import { Building, CalendarDays, Images, Lightbulb, Loader, LocateFixed, MapPin, MessageSquareText, Users, ZoomIn, ZoomOut, Checklist } from '@/components/icons'
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion, type PresenceState } from '@/hooks/useY'
import { addressMatchIds } from '@/model/addressSearch'
import { personColor } from '@/model/colors'
import { EMPTY_FILTER, filterActive } from '@/model/filter'
import { usedCategories } from '@/model/filterChoices'
import { addressTypeOf, isPassing, propsOf, docStamp, kindOf, pairKey, val, VISIBLE_KEYS } from '@/model/ops'
import { filePick, isFilePick } from '@/model/picks'
import { getRoots, KIND } from '@/model/schema'
import { languageSpeakers } from '@/model/languagePeople'
import { TRAITS } from '@/model/graphAnchors'
import { adjacency, shortestPath } from '@/model/stats'
import { LinkMark } from './Mark'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Controls } from './MainViewSwitch'
import { OptionGroup, PickBadge, ViewOptions } from './ViewOptions'
import { areaName, areaWho } from '@/model/areaNames'
import { Choosing } from './Choosing'
import { PersonContextMenu, personMenuBusy, pointOf } from './PersonActions'
import { computeLayout, dragSimulation, fitView } from './graphLayout'
import { FRAME_PAD, PART_GAP, radius, type IslandMemory, type LayoutRequest, type LayoutResult } from './graphTypes'
import { areasShown } from '@/model/areas/content'
import { paleArea } from '@/model/areas/list'
import { mayWrite } from '@/model/areas/rights'
import { framesOf } from '@/model/areas/frames'
import { dragEnd, dragKind, dragOver, hasFiles, isVCard } from './fileDrag'
import { askWhere } from './ScreenDrop'
import { AreaName, RIGHT_ICON, RightIcon } from './AreaLine'
import { openAreas } from './Areas'
import { AreaSign } from './AreaSign'
import { loadGeo } from '@/model/geoCache'
import { placeOf } from '@/model/geoPeople'
import { partsOf } from '@/model/address'
import { loadView, loadMemory, saveMemory, saveCamera, type GraphView, type Grouping, type CoreLines, type CatMode } from './graphView'
import { graphData } from './graphData'
import { useAllPicks } from './picks'
import { showPhoto } from './photo/open'
import { sortTime, type Media } from '@/model/media'
import { fileAreas, library as mediaLibrary, useMediaVersion } from '@/model/mediaStore'
import { mentionedBy } from '@/model/mentions'
import { textsVersion } from '@/model/mediaText'
import { openFact } from './Sources'
import { standIns } from './lift'
import { textWidth, graphState, drawGraph, type EA, type ViewT, type Emphasis } from './graphDraw'

/** far enough out to see a few thousand people at once */
const MIN_ZOOM = 0.03
/** What else can stand in the graph besides people. */
const SHOWN = [
  { key: 'files', label: tr('graph.files'), icon: Images },
  { key: 'events', label: tr('common.events'), icon: CalendarDays },
  { key: 'tasks', label: tr('common.tasks'), icon: Checklist },
  { key: 'places', label: tr('common.places'), icon: MapPin },
  { key: 'facts', label: tr('common.facts'), icon: MessageSquareText },
  { key: 'topics', label: tr('common.things'), icon: Lightbulb },
] as const
const CORE_LINES: { value: CoreLines; label: string }[] = [{ value: 'hidden', label: tr('graph.off') }, { value: 'faint', label: tr('graph.pale') }, { value: 'normal', label: tr('graph.normal') }]
const CAT_MODES: { value: CatMode; label: string }[] = [{ value: 'hidden', label: tr('graph.off') }, { value: 'normal', label: tr('graph.normal') }, { value: 'prominent', label: tr('graph.highlighted') }]

// ------------------------------------------------------------------ layout in the background

let worker: Worker | null | undefined
/** One layout worker per page; null if workers aren't available (then the layout runs here). */
/** So many photos and files at most, the newest: more would hide who it is about. */
const FILES_MAX = 300
const NO_FILES: Media[] = []

function layoutWorker() {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./graphLayout.worker.ts', import.meta.url), { type: 'module', name: locale })
    } catch {
      worker = null
    }
  }
  return worker
}

/**
 * The network, drawn on a canvas. Layout in graphLayout.ts (deterministic, groups get their own
 * areas), computed in a background worker.
 * - selecting or hovering emphasises the node, its neighbours and the lines between them;
 *   with several selected, the network between them. Everything else steps back.
 * - sizes, line widths, splitting of bundles and new nodes are animated
 * - Apple-style input: scroll/two-finger swipe pans, pinch (trackpad or touch) zooms,
 *   dragging a node moves it; dragging the background with the mouse chooses what is in the
 *   rectangle (Shift or Cmd: adds to the choice) and opens its menu, with a finger or the middle button it pans
 * - zooming in keeps lines and names at the same size on screen
 * - panning, zooming and animations only redraw the canvas (no React work); only what is on
 *   screen is drawn, and names, photos and arrows are left out while they would be tiny
 */
export const Graph = memo(function Graph({ presence }: { presence: PresenceState[] }) {
  const { doc, provider, status, user, selection, clickThing, clickGround, select, filter, setFilter, picked, setPicked, togglePick } = useApp()
  // the graph follows changes once editing pauses for a second, and only recomputes when
  // something it shows changed (names, sub-info, photos, connections, categories, core members)
  const version = useDocVersion(doc, { debounceMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamp = useMemo(() => docStamp(doc, { links: true, keys: [...VISIBLE_KEYS, 'adr', 'date', 'lang'] }) ?? 'v' + version, [doc, version])
  const { things, core } = getRoots(doc)
  const containerRef = useRef<HTMLDivElement>(null), zone = useId()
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
  const coreLines: CoreLines = gv.coreLines ?? 'faint'
  const groupNames = gv.groupNames ?? false
  const grouping: Grouping = gv.grouping ?? 'links'
  const traitsOff = gv.traitsOff ?? []

  // ---------------------------------------------------------------- data (only when the document or filters change)
  // frames of the areas, for whoever is in more than one
  const library = useMediaVersion(), inFiles = fileAreas()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mine = useMemo(() => areasShown(doc, inFiles), [doc, version, inFiles])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => usedCategories(doc), [doc, version])
  const framed = mine.length > 1, areasOff = gv.areasOff ?? []
  const mineKey = framed ? mine.map((a) => a.id).join('|') : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // photos and files, when they are asked for: the newest, without facts and what is written about another file
  const shownFiles = useMemo(
    () => (gv.files ? mediaLibrary().live.filter((m) => !m.props.fact && !m.props.transcriptOf).sort((a, b) => sortTime(b) - sortTime(a)).slice(0, FILES_MAX) : NO_FILES),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gv.files, library],
  )
  // who is on photos and in documents together stands closer: every one the device knows, shown or not
  const together = gv.together !== false
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sharedMedia = useMemo(() => (together ? mediaLibrary().live : NO_FILES), [together, library])
  const texts = textsVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => graphData(doc, filter, gv, mineKey ? mineKey.split('|') : [], shownFiles, { named: (id) => mentionedBy(doc, id), media: sharedMedia }), [doc, stamp, filter, gv, mineKey, shownFiles, sharedMedia, texts])

  // ---------------------------------------------------------------- everything the canvas needs, outside React
  const st = useRef(graphState(data)).current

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
    const { nodeIds, pairs, degree, label, anchors, weightOf, frames } = data
    // with frames the picture is another one: it is remembered on its own
    const mode = data.mode + (frames ? ':areas' : '')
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
      if (data.fileOf.has(id)) continue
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
      info: nodeIds.map((id) =>
        // a file takes the room of its square: its name shows only when the pointer is on it
        data.fileOf.has(id)
          ? { core: false, org: false, file: true, label: '', degree: 0, nameW: 0, hintW: 0 }
          : {
              core: core.has(id),
              // an event or a place: a square like an organisation, with its sign
              org: kindOf(things.get(id)) === KIND.org || data.sideOf.has(id),
              label: label.name(id),
              degree: degree.get(id) ?? 0,
              nameW: textWidth(label.name(id), `600 12px ${font}`),
              hintW: textWidth(label.hint(id), `400 10px ${font}`),
            },
      ),
      pairs: [...pairs.entries()].map(([key, p]) => ({ key, a: p.a, b: p.b, weight: weightOf(p) })),
      anchors,
      previous,
      previousIslands,
      geo,
      first: !previous.length,
      frames,
    }
    const turn = ++seq.current
    const apply = ({ nodes, groups, islands, parts }: LayoutResult) => {
      if (turn !== seq.current) return // a newer layout is on its way
      st.parts = parts ?? []
      framesRef.current()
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
        st.view = fitView(nodes, st.size.w, st.size.h, st.groups, st.parts)
      } else if (nodes.length && st.size.w >= 50 && !nodes.some((n) => Math.abs((n.x ?? 0) * st.view.k + st.view.x) < st.size.w / 2 && Math.abs((n.y ?? 0) * st.view.k + st.view.y) < st.size.h / 2)) {
        // the picture was drawn together, and nobody is left where one was looking
        setView(() => fitView(nodes, st.size.w, st.size.h, st.groups, st.parts))
      }
      updateTargets()
      kickRef.current()
    }
    const w = layoutWorker()
    if (!w) return apply(computeLayout(req))
    const onMessage = (e: MessageEvent<LayoutResult & { seq: number }>) => e.data.seq === turn && apply(e.data)
    w.addEventListener('message', onMessage)
    w.postMessage({ ...req, seq: turn })
    return () => w.removeEventListener('message', onMessage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.signature, geoReady])

  // ---------------------------------------------------------------- frames of the areas
  /** The rectangles for the parts as they are laid out: the biggest area outermost, each with its name and colour. */
  const framesRef = useRef(() => {})
  framesRef.current = () => {
    // the area only oneself is in is pale: like every other its frame holds only who is in it
    const frames = framesOf(st.parts, data.frames?.shown ?? []), pale = paleArea(mine, user)?.id
    const order = [...new Set(frames.map((f) => f.area))], step = Math.min(22, (PART_GAP / 2 - FRAME_PAD - 18) / Math.max(1, order.length - 1))
    st.frames = frames.map((f) => {
      const a = mine.find((x) => x.id === f.area)
      return { ...f, name: a ? areaName(doc, a, user) : '', icon: a?.right && RIGHT_ICON[a.right].path, color: a?.color ?? '#64748b', pad: FRAME_PAD + step * (order.length - 1 - order.indexOf(f.area)), pale: f.area === pale }
    })
    kickRef.current()
  }
  // a new name or colour of an area
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => framesRef.current(), [mine])

  // ---------------------------------------------------------------- emphasis (selection / hover)
  // ringed: the open and the chosen people
  const selectedIds = useMemo(() => [...new Set([...(selection.kind === 'things' ? selection.ids : selection.kind === 'event' || selection.kind === 'place' || selection.kind === 'topic' ? [selection.id] : []), ...picked.map((p) => (isFilePick(p) ? p.slice(5) : p))])], [selection, picked])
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
  useLayoutEffect(() => drawGraph(canvasRef.current!, containerRef.current!, st, kickRef), [st])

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
      if (n.org || n.file ? Math.max(Math.abs(dx), Math.abs(dy)) <= r : dx * dx + dy * dy <= r * r) return { node: n.id }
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
  /** The area whose name on its frame is under the pointer: the one drawn last, if several are. */
  const titleAt = (clientX: number, clientY: number) => {
    const p = toGraph(clientX, clientY)
    return st.titleRects.findLast((t) => p.x >= t.x0 && p.x <= t.x1 && p.y >= t.y0 && p.y <= t.y1)?.area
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
  const drag = useRef<{ kind: 'pan' | 'node' | 'pinch'; /** a rectangle that chooses, instead of moving the view */ mark?: boolean; /** who was chosen before it */ had?: string[]; id?: string; group?: number; /** begun on the name of this area */ area?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean; d0?: number; m0?: { x: number; y: number }; v0?: ViewT } | null>(null)
  const pinchInfo = () => {
    const [a, b] = [...pointers.current.values()]
    return { d: Math.hypot(a.x - b.x, a.y - b.y), m: local((a.x + b.x) / 2, (a.y + b.y) / 2) }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    // right click: the context menu, no pan or click; a tap that closes a menu does nothing else
    if ((e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) || personMenuBusy()) return
    // the mouse draws a rectangle on the background; the view moves with two fingers, the wheel or the middle button
    const mark = e.pointerType === 'mouse' && e.button === 0, had = e.shiftKey || e.metaKey || e.ctrlKey ? picked : []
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
      drag.current = { kind: 'pan', mark, had, group: g, sx: e.clientX, sy: e.clientY, ox: st.view.x, oy: st.view.y, moved: false }
      return
    }
    const h = e.button === 1 ? null : hitTest(e.clientX, e.clientY)
    if (h?.node) {
      const n = st.nodes.get(h.node)!
      drag.current = { kind: 'node', id: h.node, sx: e.clientX, sy: e.clientY, ox: n.x ?? 0, oy: n.y ?? 0, moved: false }
    } else drag.current = { kind: 'pan', mark, had, id: h?.pair, area: e.button === 1 ? undefined : titleAt(e.clientX, e.clientY), sx: e.clientX, sy: e.clientY, ox: st.view.x, oy: st.view.y, moved: false }
  }
  /** The rectangle that is being drawn, and who is in it: chosen while it is drawn. */
  const markRef = useRef<HTMLDivElement>(null)
  const pickOfNode = (id: string) => (st.data.fileOf.has(id) ? filePick(id) : id)
  useAllPicks(containerRef, () => data.nodeIds.map(pickOfNode))
  const markTo = (d: NonNullable<typeof drag.current>, x: number, y: number) => {
    const box = containerRef.current!.getBoundingClientRect(), el = markRef.current!
    const l = Math.min(d.sx, x), t = Math.min(d.sy, y), w = Math.abs(x - d.sx), h = Math.abs(y - d.sy)
    Object.assign(el.style, { display: 'block', left: `${l - box.left}px`, top: `${t - box.top}px`, width: `${w}px`, height: `${h}px` })
    const a = toGraph(l, t), b = toGraph(l + w, t + h)
    const inside = [...st.nodes.values()].filter((n) => (st.anim.nodes.get(n.id)?.o ?? 0) > 0.05 && n.x != null && n.y != null && n.x >= a.x && n.x <= b.x && n.y >= a.y && n.y <= b.y).map((n) => pickOfNode(n.id))
    setPicked([...new Set([...(d.had ?? []), ...inside])])
  }
  const lastHover = useRef<string>('')
  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (!d) {
      if (e.pointerType !== 'mouse') return
      const g = groupAt(e.clientX, e.clientY)
      setHoverGroup(g)
      let h = g >= 0 ? null : hitTest(e.clientX, e.clientY)
      // the name of an area lies over the lines, and says who is in it
      const area = g >= 0 || h?.node ? undefined : titleAt(e.clientX, e.clientY)
      if (area) h = null
      const about = mine.find((a) => a.id === area), el = containerRef.current!, title = about ? areaWho(doc, about) : ''
      if (el.title !== title) el.title = title
      const key = h?.node ? 'n' + h.node : h?.pair ? 'p' + h.pair : ''
      containerRef.current!.style.cursor = key || area || g >= 0 ? 'pointer' : ''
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
      if (d.moved && d.mark) markTo(d, e.clientX, e.clientY)
      else if (d.moved) setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }))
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
    if (d.mark && d.moved) return void (markRef.current!.style.display = 'none')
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
        const side = st.data.sideOf.get(d.id!)
        if ((side || n?.file) && (e.metaKey || e.ctrlKey)) togglePick([pickOfNode(d.id!)])
        else if (n?.file) showPhoto(d.id!)
        else if (side === 'fact') openFact(val(things.get(d.id!), 'text'))
        else if (side) select({ kind: side, id: d.id! })
        else clickThing(d.id!, e.metaKey || e.ctrlKey)
      }
    } else if (!d.moved) {
      if (d.group != null) showGroup(d.group)
      else if (d.area) openAreas(d.area)
      else if (d.id && !st.data.pairs.get(d.id)?.file) {
        const [a, b] = d.id.split('|')
        select({ kind: 'pair', a, b })
      } else clickGround()
      // a tap on the background leaves the sheet as it is (it closes with its X)
    }
  }

  // while somebody is held, a picture of them stands in their place (lift.ts)
  useEffect(() =>
    standIns(containerRef.current!, (x, y) => {
      const id = groupAt(x, y) < 0 ? hitTest(x, y)?.node : undefined, n = id && st.nodes.get(id), d = id && st.anim.nodes.get(id)
      if (!n || !d || st.away) return
      const { k } = st.view, r = radius(n) * Math.min(1, 1 / Math.sqrt(k)) * d.s * k
      const left = st.size.w / 2 + st.view.x + d.x * k - r, top = st.size.h / 2 + st.view.y + d.y * k - r
      // sharp also when it is larger beside its menu
      const el = st.face(n, Math.ceil(Math.max(2 * r, 64) * (devicePixelRatio || 1)))
      el.style.cssText = `position:absolute;pointer-events:none;left:${left}px;top:${top}px;width:${2 * r}px;height:${2 * r}px;border-radius:${n.file ? r * 0.18 : n.org ? r * 0.45 : r}px`
      canvasRef.current!.after(el)
      st.away = n.id
      kickRef.current()
      return {
        el,
        done() {
          st.away = null
          kickRef.current()
          // once the canvas shows them again
          requestAnimationFrame(() => requestAnimationFrame(() => el.remove()))
        },
      }
    }),
  )

  /** Right click or long press: the context menu of the node under it (none on empty space). */
  const menuFor = (e: Event | undefined) => {
    const p = pointOf(e)
    const h = p && groupAt(p.x, p.y) < 0 ? hitTest(p.x, p.y) : null
    if (h?.node) return [pickOfNode(h.node)]
    // the background: something new, in the areas whose frames lie below
    if (!p || h || groupAt(p.x, p.y) >= 0) return null
    const at = toGraph(p.x, p.y), below = [...new Set(st.frameRects.filter((f) => at.x >= f.x0 && at.x <= f.x1 && at.y >= f.y0 && at.y <= f.y1).map((f) => f.area))]
    return { ids: [], top: <AddItems into={below} /> }
  }
  /**
   * Files from outside. On somebody: they are theirs, in their areas. On the frame of an area: into that area,
   * belonging to nobody. Beside all of it, or with Alt held: only uploaded. Each time it asks first (ScreenDrop).
   */
  const dropAt = (e: React.DragEvent): { node?: string; area?: string } => {
    if (e.altKey) return {}
    const node = groupAt(e.clientX, e.clientY) < 0 ? hitTest(e.clientX, e.clientY)?.node : undefined
    if (node && !st.data.fileOf.has(node) && !st.data.sideOf.has(node)) return { node }
    // the innermost frame: the one that was drawn last
    const at = toGraph(e.clientX, e.clientY), below = st.frameRects.filter((f) => at.x >= f.x0 && at.x <= f.x1 && at.y >= f.y0 && at.y <= f.y1)
    const area = below.sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0]?.area
    return area && mayWrite(doc, area) ? { area } : {}
  }
  const lightUp = (on: typeof st.dropOn) => {
    if (st.dropOn?.node === on?.node && st.dropOn?.area === on?.area) return
    st.dropOn = on
    kickRef.current()
  }
  const onFilesOver = (e: React.DragEvent) => {
    if (!hasFiles(e.dataTransfer) || !e.currentTarget.contains(e.target as Node)) return
    const on = dropAt(e)
    // beside everything the whole window takes them, with its own frame
    if (!on.node && !on.area) return lightUp(null)
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, dragKind(e.dataTransfer))
    lightUp(on)
  }
  const onFilesDrop = (e: React.DragEvent) => {
    const on = hasFiles(e.dataTransfer) ? dropAt(e) : {}
    lightUp(null)
    // contacts to import are for the window as a whole
    if ((!on.node && !on.area) || [...e.dataTransfer.files].some(isVCard)) return
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    askWhere([...e.dataTransfer.files], on.node ? [on.node] : [], on.area ? { areas: [on.area] } : {})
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
      data-picks-own
      className="relative h-full w-full touch-none overflow-hidden text-foreground select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragEnter={onFilesOver}
      onDragOver={onFilesOver}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && lightUp(null)}
      onDrop={onFilesDrop}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse' || drag.current) return
        lastHover.current = ''
        containerRef.current!.title = ''
        setHover(null)
        setHoverGroup(-1)
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <Choosing ref={markRef} />
      {(empty || laying) && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
          {!empty || !(provider.synced || status.lastSyncAt > 0) ? (
            <>
              <Loader className="size-4 animate-spin" /> {empty ? tr('common.contacts-loading') : tr('graph.computing')}
            </>
          ) : filterActive(filter) ? (
            tr('graph.no-results')
          ) : (
            tr('common.contacts-empty')
          )}
        </p>
      )}
      <Controls
        options={
          <ViewOptions
            help="graph"
            beside
            changed={[filter.showOrgs !== EMPTY_FILTER.showOrgs, ...SHOWN.map(({ key }) => !!gv[key]), !together, groupNames, grouping === 'traits', grouping === 'traits' && traitsOff.length, framed && mine.filter((a) => areasOff.includes(a.id)).length, coreLines !== 'faint', lines.filter((c) => modeOf(c.id) !== 'prominent').length]}
            onReset={() => {
              setGv((g) => ({ cats: {}, v: g.v }))
              setFilter({ ...filter, showOrgs: EMPTY_FILTER.showOrgs })
            }}
          >
            <OptionGroup title={tr('viewOptions.show')} badges>
              <PickBadge icon={<Building />} label={tr('common.orgs')} on={filter.showOrgs} onClick={() => setFilter({ ...filter, showOrgs: !filter.showOrgs })} />
              {SHOWN.map(({ key, label, icon: Icon }) => (
                <PickBadge key={key} icon={<Icon />} label={label} on={!!gv[key]} onClick={() => setGv((g) => ({ ...g, [key]: !g[key] }))} />
              ))}
            </OptionGroup>
            {framed && (
              <OptionGroup title={tr('areas.title')} help="area-graph" badges>
                {mine.map((a) => (
                  <PickBadge
                    key={a.id}
                    title={tr('graph.area-only')}
                    icon={<AreaSign colors={[a.color]} size="md" />}
                    label={<AreaName area={a} />}
                    extra={a.right && <RightIcon right={a.right} />}
                    on={!areasOff.includes(a.id)}
                    onClick={(e) => {
                      if (!e.altKey) return setGv((g) => ({ ...g, areasOff: areasOff.includes(a.id) ? areasOff.filter((x) => x !== a.id) : [...areasOff, a.id] }))
                      // Alt: only this one, and again: all
                      const others = mine.filter((x) => x.id !== a.id).map((x) => x.id), only = !areasOff.includes(a.id) && others.every((x) => areasOff.includes(x))
                      setGv((g) => ({ ...g, areasOff: only ? [] : others }))
                    }}
                  />
                ))}
              </OptionGroup>
            )}
            <OptionGroup title={tr('viewOptions.layout')}>
              <SwitchRow label={tr('graph.together')} checked={together} onChange={(v) => setGv((g) => ({ ...g, together: v }))} />
              <SwitchRow label={tr('graph.group-names')} checked={groupNames} onChange={(v) => setGv((g) => ({ ...g, groupNames: v }))} />
              <SwitchRow label={tr('graph.group-by-traits')} checked={grouping === 'traits'} onChange={(v) => setGv((g) => ({ ...g, grouping: v ? 'traits' : 'links' }))} />
            </OptionGroup>
            {grouping === 'traits' && (
              <OptionGroup title={tr('graph.traits')} badges>
                {TRAITS.map((t) => (
                  <PickBadge key={t.key} label={t.label} on={!traitsOff.includes(t.key)} onClick={() => setGv((g) => ({ ...g, traitsOff: traitsOff.includes(t.key) ? traitsOff.filter((x) => x !== t.key) : [...traitsOff, t.key] }))} />
                ))}
              </OptionGroup>
            )}
            <OptionGroup title={tr('graph.lines')}>
              <ChoiceRow label={tr('graph.core-lines')} value={coreLines} options={CORE_LINES} onChange={(m) => setGv((g) => ({ ...g, coreLines: m }))} />
              {lines.map((c) => (
                <ChoiceRow key={c.id} icon={<LinkMark c={{ color: modeOf(c.id) === 'prominent' ? c.color : c.muted, icon: c.icon }} />} label={c.label} value={modeOf(c.id)} options={CAT_MODES} onChange={(m) => setGv((g) => ({ ...g, cats: { ...g.cats, [c.id]: m } }))} />
              ))}
            </OptionGroup>
          </ViewOptions>
        }
      >
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-in')} onClick={() => zoomAt(1.25)}>
          <ZoomIn />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-out')} onClick={() => zoomAt(0.8)}>
          <ZoomOut />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.find-me')} onClick={showMe}>
          <LocateFixed />
        </Button>
        <Button variant="ghost" size="icon" className="rounded-none" title={tr('graph.show-all-persons')} onClick={() => setView(() => fitView([...st.nodes.values()], st.size.w, st.size.h, st.groups, st.parts))}>
          <Users />
        </Button>
      </Controls>
    </div>
    </PersonContextMenu>
  )
})
