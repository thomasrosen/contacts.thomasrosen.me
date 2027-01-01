import type { Simulation } from 'd3-force'
import { useUi } from '@/state/ui'
import { setOf } from '@/model/picks'
import { cachedPhotoSrc, photoSrc, onPhotosChanged } from '@/model/photos'
import { textOn } from '@/model/colors'
import { isDark, onDarkChange } from '@/hooks/useDark'
import type { CoreLines } from './graphView'
import { markOf, readMark } from '@/model/mark'
import { POINT } from '@/model/sign'
import { drawMark, drawPath } from './markDraw'
import { drawSign, pictureOf } from './signDraw'
import { growth } from '@/lib/paneRoom'
import { docKind, hasPreview, type DocKind, type Media } from '@/model/media'
import { cachedMediaSrc, mediaSrc } from '@/model/mediaPictures'
import { fitView } from './graphLayout'
import type { GraphData } from './graphData'
import { radius, boxOf, type LayoutGroup, type LayoutNode, type LayoutPart } from './graphTypes'

// ------------------------------------------------------------------ drawing helpers

let measureCtx: CanvasRenderingContext2D | null = null
/** width of a text in px, as the canvas draws it */
export function textWidth(text: string, font: string) {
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

/** A circle for somebody, a rounded square for an organisation, a nearly square one for a photo or file. */
function shapePath(c: Ctx2D, n: { org: boolean; file?: boolean }, x: number, y: number, r: number) {
  c.beginPath()
  if (n.file) c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.18)
  else if (n.org) c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.45)
  else c.arc(x, y, r, 0, Math.PI * 2)
}
const ORG = { org: true }, PERSON = { org: false }
/** The sign of a file without a picture, by what it is. */
const FILE_SIGNS: Record<DocKind, string> = { pdf: 'description', table: 'description', text: 'article', audio: 'mic', image: 'image', video: 'movie', file: 'description' }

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

// ------------------------------------------------------------------ animation

/** So much of the canvas lies below the bars of the app, at the top and at the bottom (CSS pixels). */
const BAR_TOP = 64, BAR_BOTTOM = 76

/** A text that is no wider than `max`: cut at the end with … if it has to be, empty when not even two letters fit. The font is set before. */
function fitText(c: CanvasRenderingContext2D, text: string, max: number): string {
  if (c.measureText(text).width <= max) return text
  const letters = [...text]
  for (let n = letters.length - 1; n >= 2; n--) {
    const cut = `${letters.slice(0, n).join('').trimEnd()}…`
    if (c.measureText(cut).width <= max) return cut
  }
  return ''
}

/** The line around an area: a rectangle with round corners. */
function framePath(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, r: number) {
  c.beginPath()
  c.moveTo(x0 + r, y0)
  c.arcTo(x1, y0, x1, y1, r)
  c.arcTo(x1, y1, x0, y1, r)
  c.arcTo(x0, y1, x0, y0, r)
  c.arcTo(x0, y0, x1, y0, r)
  c.closePath()
}

/**
 * Where the line of a frame carries the name: it grows thicker there, evenly to both sides of the line, as a pill with
 * half circles at its ends, and a hollow curve leads from the line into each of them, so there is no corner.
 * `hw`: half of the straight part, `u`: half of its height, `f`: the radius of the hollow curves, `t`: half of the line elsewhere.
 */
function swellPath(c: CanvasRenderingContext2D, cx: number, y: number, hw: number, u: number, f: number, t: number) {
  // so far beside the half circle the hollow curve leaves the line, and at this angle the two meet
  const dx = Math.sqrt(Math.max(0, (u + f) ** 2 - (t + f) ** 2)), at = Math.atan2(t + f, dx)
  const l = cx - hw, r = cx + hw, q = Math.PI / 2
  c.beginPath()
  c.moveTo(l - dx, y - t)
  c.arc(l - dx, y - t - f, f, q, at, true)
  c.arc(l, y, u, at + Math.PI, -q)
  c.arc(r, y, u, -q, -at)
  c.arc(r + dx, y - t - f, f, Math.PI - at, q, true)
  c.lineTo(r + dx, y + t)
  c.arc(r + dx, y + t + f, f, -q, at - Math.PI, true)
  c.arc(r, y, u, at, q)
  c.arc(l, y, u, q, Math.PI - at)
  c.arc(l - dx, y + t + f, f, -at, -q, true)
  c.closePath()
}

/** displayed (animated) values; they follow their targets a bit every frame */
type NA = { x: number; y: number; s: number; o: number }
export type EA = { w: number; o: number; open: number }
const ease = (cur: number, target: number, f: number) => (Math.abs(target - cur) < 0.002 ? target : cur + (target - cur) * f)

type Node = LayoutNode
export type Emphasis = { primary: Set<string>; nodes: Set<string>; edges: Set<string> } | null
export type ViewT = { x: number; y: number; k: number }

/** Everything the canvas needs, outside of React. */
export const graphState = (data: GraphData) => ({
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
  /** the parts the layout put together (who is in the same areas), and the frames of the areas around them */
  parts: [] as LayoutPart[],
  frames: [] as { area: string; name: string; /** the drawing of what one may do there oneself, in a box of 960 above the line */ icon?: string; color: string; parts: number[]; pad: number; /** the area only oneself is in */ pale?: boolean }[],
  /** where the frames were drawn last, in the graph's own measure: for what lies below the pointer */
  frameRects: [] as { area: string; x0: number; y0: number; x1: number; y1: number }[],
  /** where their names were drawn last, in the same measure: a click opens the area */
  titleRects: [] as { area: string; x0: number; y0: number; x1: number; y1: number }[],
  /** files are dragged over it: who or which area they would go to lights up */
  dropOn: null as { node?: string; area?: string } | null,
  coreLines: 'faint' as CoreLines,
  groupNames: false,
  /** an element stands in its place while it is held (lift.ts) */
  away: null as string | null,
  /** what it looks like by itself, as a square picture of so many pixels */
  face: (_: LayoutNode, side: number): HTMLCanvasElement => Object.assign(document.createElement('canvas'), { width: side, height: side }),
})
type GraphState = ReturnType<typeof graphState>

/** Draws `st` on the canvas, whenever `kick` is called and as long as something in it moves. Gives what ends it. */
export function drawGraph(canvas: HTMLCanvasElement, container: HTMLElement, st: GraphState, kick: { current: () => void }) {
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
    kick.current()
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
        kick.current()
      }
      img.onerror = () => st.photos.set(id, 'missing')
      img.src = src
    }
    const cached = cachedPhotoSrc(id)
    if (cached) load(cached)
    else void photoSrc(id).then(load)
    return null
  }

  /** The small picture of a photo or file, loaded once it is drawn. */
  const picture = (m: Media) => {
    const p = st.photos.get(m.id)
    if (p) return typeof p === 'object' ? p : null
    st.photos.set(m.id, 'loading')
    const load = (src: string | null | undefined) => {
      if (!src) return st.photos.set(m.id, 'missing')
      const img = new Image()
      img.onload = () => {
        st.photos.set(m.id, img)
        kick.current()
      }
      img.onerror = () => st.photos.set(m.id, 'missing')
      img.src = src
    }
    const cached = cachedMediaSrc(m, 64)
    if (cached) load(cached)
    else void mediaSrc(m, 64).then(load)
    return null
  }

  /** Somebody or something itself, without rings and name. `points`: a place has room for its point. Says whether it has one. */
  const drawNode = (c: Ctx2D, n: Node, x: number, y: number, r: number, k: number, points = true) => {
    const { data, colors } = st, lab = data.label, screen = 1 / Math.max(k, 1)
    // photos only once they are big enough on screen to be recognisable
    const photoId = r * k > 6 ? lab.photo(n.id) : undefined
    const img = photoId ? photo(photoId) : null
    const file = n.file ? data.fileOf.get(n.id) : undefined
    // a place is a needle, as on the map, once there is room for the point
    const sign = img || file ? undefined : lab.sign(n.id), needle = points && !!sign && !sign.org && r * k > 7
    if (file) {
      // its picture fills the square; without one, the sign of what it is on the grey of an organisation
      const pic = r * k > 3 && hasPreview(file) ? picture(file) : null
      if (pic) {
        c.save()
        shapePath(c, n, x, y, r)
        c.clip()
        const side = Math.min(pic.width, pic.height)
        c.drawImage(pic, (pic.width - side) / 2, (pic.height - side) / 2, side, side, x - r, y - r, r * 2, r * 2)
        c.restore()
        shapePath(c, n, x, y, r)
        c.strokeStyle = colors.orgLine
        c.lineWidth = screen
        c.stroke()
      } else {
        c.save()
        c.translate(x, y)
        c.scale(r, r)
        shapePath(c, n, 0, 0, 1)
        c.fillStyle = st.grad!.org
        c.fill()
        c.restore()
        if (r * k > 5) drawMark(c, markOf(FILE_SIGNS[docKind(file)], ''), x, y, r * 1.2, 'white', colors.font)
      }
    } else if (img) {
      if (n.org) {
        shapePath(c, ORG, x, y, r)
        c.fillStyle = colors.orgBg
        c.fill()
        c.strokeStyle = colors.orgLine
        c.lineWidth = 1
        c.stroke()
        const box = r * 1.7, scale = Math.min(box / img.width, box / img.height)
        c.drawImage(img, x - (img.width * scale) / 2, y - (img.height * scale) / 2, img.width * scale, img.height * scale)
      } else {
        c.save()
        shapePath(c, PERSON, x, y, r)
        c.clip()
        const side = Math.min(img.width, img.height)
        c.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, x - r, y - r, r * 2, r * 2)
        c.restore()
      }
    } else if (sign && (!n.org || sign.mark)) {
      drawSign(c, sign, x, y, r * 2, { dark: isDark(), needle, bare: r * k <= 5 }, r * k > 6 ? pictureOf(sign, () => kick.current()) : undefined)
    } else {
      c.save()
      c.translate(x, y)
      c.scale(r, r)
      shapePath(c, n, 0, 0, 1)
      c.fillStyle = n.org ? st.grad!.org : st.grad!.person
      c.fill()
      c.restore()
      if (r * k > 5) {
        const mark = lab.mark(n.id)
        if (mark) drawMark(c, readMark(mark).emoji || markOf(readMark(mark).icon, ''), x, y, r * 1.05, 'white', colors.font)
        else {
          c.font = `600 ${r * 0.75}px ${colors.font}`
          c.fillStyle = 'white'
          c.textBaseline = 'middle'
          c.fillText(lab.initials(n.id), x, y + r * 0.03)
          c.textBaseline = 'alphabetic'
        }
      }
    }
    return needle
  }
  st.face = (n, side) => {
    const el = document.createElement('canvas'), c = el.getContext('2d')!
    el.width = el.height = side
    c.textAlign = 'center'
    drawNode(c, n, side / 2, side / 2, side / 2, 1, false)
    return el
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

    // the frames of the areas: a rectangle around the parts of each, the biggest area outermost
    st.frameRects = []
    st.titleRects = []
    // the names come after all lines, so that the line of a frame further in never runs through one
    const names: (() => void)[] = []
    for (const f of st.frames) {
      let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity
      for (const i of f.parts) {
        const p = st.parts[i]
        if (!p) continue
        fx0 = Math.min(fx0, p.x0)
        fy0 = Math.min(fy0, p.y0)
        fx1 = Math.max(fx1, p.x1)
        fy1 = Math.max(fy1, p.y1)
        // whoever was dragged out of their place takes the frame along
        for (const id of p.ids) {
          const n = nodes.get(id), d = disp(id)
          if (!n || !d) continue
          const b = boxOf(n)
          fx0 = Math.min(fx0, d.x - b.hw)
          fx1 = Math.max(fx1, d.x + b.hw)
          fy0 = Math.min(fy0, d.y - b.top)
          fy1 = Math.max(fy1, d.y + b.bottom)
        }
      }
      if (fx0 > fx1) continue
      fx0 -= f.pad
      fy0 -= f.pad
      fx1 += f.pad
      fy1 += f.pad
      st.frameRects.push({ area: f.area, x0: fx0, y0: fy0, x1: fx1, y1: fy1 })
      if (fx1 < x0 || fx0 > x1 || fy1 < y0 || fy0 > y1) continue
      const lit = st.dropOn?.area === f.area && !st.dropOn.node, pale = f.pale && !lit
      // its name stands on the line itself, in the middle of the upper one, which grows thicker there so that the name fits into it.
      // It is never wider than the frame, and stands on the lower line when only that one can be seen.
      const fs = Math.max(13, 12 / k), high = fs * 1.8, u = high / 2, r = Math.min(10, (fx1 - fx0) / 2, (fy1 - fy0) / 2), room = fx1 - fx0 - 2 * r
      const lw = pale ? Math.max(1.5, 1.5 / k) : Math.max(3, 2.5 / k) * (lit ? 2 : 1), t = lw / 2
      c.font = `600 ${fs}px ${colors.font}`
      // the name reaches into the half circles at the ends; beside them there is always room for a curve.
      // Left of it stands what one may do in the area
      const sign = f.icon ? fs * 1.2 : 0, before = sign && sign + fs * 0.3
      const name = fitText(c, f.name, room - high * 1.2 + fs * 0.5 - before), tw = name ? before + c.measureText(name).width : 0, hw = Math.max(0, tw / 2 - fs * 0.25)
      // the hollow curves are as wide as the half circles, and tighter where the frame is narrow
      const free = (room - 2 * hw) / 2, hollow = Math.max(0, Math.min(u, (free * free - u * u + t * t) / (2 * (u - t))))
      const run = Math.sqrt(Math.max(0, (u + hollow) ** 2 - (t + hollow) ** 2))
      // what of the canvas is not below the bars at the top and the bottom
      const seenTop = (BAR_TOP - h / 2 - vy) / k, seenBottom = (h / 2 - BAR_BOTTOM - vy) / k
      const bottom = fy0 - high / 2 < seenTop && fy1 + high / 2 <= seenBottom && fy1 > seenTop
      // in the middle of what can be seen of the line, so in the middle of the frame when all of it can
      const left = fx0 + r + run + hw, right = fx1 - r - run - hw
      const mid = Math.min(right, Math.max(left, (Math.max(fx0, x0 + m) + Math.min(fx1, x1 - m)) / 2)), cy = bottom ? fy1 : fy0
      // where the name of a frame around this one stands there already: beside it, as close to the middle as there is room
      const half = hw + u, near = st.titleRects.filter((q) => cy - u < q.y1 && cy + u > q.y0), clear = (x: number) => near.every((q) => x + half <= q.x0 || x - half >= q.x1)
      const cx = [mid, ...near.flatMap((q) => [q.x0 - half - run, q.x1 + half + run])].filter((x) => x >= left && x <= right && clear(x)).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ?? mid
      framePath(c, fx0, fy0, fx1, fy1, r)
      // hardly any colour inside: the line says which area it is, and coloured lines between people stay readable
      c.globalAlpha = lit ? 0.2 : pale ? 0.015 : 0.025
      c.fillStyle = f.color
      c.fill()
      c.globalAlpha = pale ? 0.55 : 1
      c.strokeStyle = f.color
      c.lineWidth = lw
      c.stroke()
      c.globalAlpha = 1
      if (!name) continue
      st.titleRects.push({ area: f.area, x0: cx - half, y0: cy - u, x1: cx + half, y1: cy + u })
      names.push(() => {
        c.font = `600 ${fs}px ${colors.font}`
        c.fillStyle = f.color
        c.globalAlpha = pale ? 0.55 : 1
        // this line is pale: below its name the canvas comes first, else the line would show through
        if (pale) {
          swellPath(c, cx, cy, hw, u, hollow, t)
          c.globalAlpha = 1
          c.fillStyle = colors.halo
          c.fill()
          c.globalAlpha = 0.55
          c.fillStyle = f.color
        }
        swellPath(c, cx, cy, hw, u, hollow, t)
        c.fill()
        c.globalAlpha = 1
        c.fillStyle = textOn(f.color)
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(name, cx + before / 2, cy + fs * 0.04)
        if (f.icon) drawPath(c, f.icon, cx - tw / 2 + sign / 2, cy, sign)
      })
    }
    for (const draw of names) draw()
    c.globalAlpha = 1
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'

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
      const sel = setOf(selected).has(n.id)
      const other = focusColor.get(n.id)
      const emph = em?.nodes.has(n.id)
      const withName = showNames
      const lab = data.label
      c.globalAlpha = n.id === st.away ? 0 : d.o
      if (other) {
        shapePath(c, n, d.x, d.y, r + 7 * screen)
        c.setLineDash([4 * screen, 3 * screen])
        c.strokeStyle = other
        c.lineWidth = 3 * screen
        c.stroke()
        c.setLineDash([])
      }
      if (sel) {
        shapePath(c, n, d.x, d.y, r + 4 * screen)
        c.strokeStyle = colors.selected
        c.lineWidth = 3 * screen
        c.stroke()
      }
      // files are held over them: a frame of dashes around
      if (st.dropOn?.node === n.id) {
        shapePath(c, n, d.x, d.y, r + 8 * screen)
        c.globalAlpha = 0.15
        c.fillStyle = colors.selected
        c.fill()
        c.globalAlpha = d.o
        c.setLineDash([6 * screen, 4 * screen])
        c.strokeStyle = colors.selected
        c.lineWidth = 3 * screen
        c.stroke()
        c.setLineDash([])
      }
      const needle = drawNode(c, n, d.x, d.y, r, k)
      c.globalAlpha = d.o
      if (n.file ? emph && em?.primary.has(n.id) : withName) {
        const fs = 12 * screen
        c.font = `${emph ? 600 : 400} ${fs}px ${colors.font}`
        c.strokeStyle = colors.halo
        c.lineWidth = 3 * screen
        const ny = d.y + r * (needle ? 1 + 2 * POINT : 1) + 15 * screen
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
      const lab = data.label, /* with everybody chosen no name could be read */ few = setOf(selected).size <= 30
      const cand: { n: Node; d: NA; prio: number; must: boolean }[] = []
      for (const n of nodes.values()) {
        const d = disp(n.id)
        if (!d || n.file || d.o < 0.3 || d.x < x0 || d.x > x1 || d.y < y0 || d.y > y1) continue
        const must = n.core || (few && setOf(selected).has(n.id)) || !!em?.nodes.has(n.id)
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
  kick.current = () => {
    if (!st.raf) st.raf = requestAnimationFrame(frame)
  }
  const offPhotos = onPhotosChanged(() => {
    for (const [id, p] of st.photos) if (p === 'missing') st.photos.delete(id)
    kick.current()
  })
  const ro = new ResizeObserver(([e]) => {
    const k = growth(st.size.w, e.contentRect.width)
    if (st.fitted && k !== 1) st.view = { x: st.view.x * k, y: st.view.y * k, k: st.view.k * k }
    st.size = { w: e.contentRect.width, h: e.contentRect.height }
    if (!st.fitted && st.nodes.size && st.size.w >= 50) {
      st.fitted = true
      st.view = fitView([...st.nodes.values()], st.size.w, st.size.h, st.groups, st.parts)
    }
    draw()
    kick.current()
  })
  ro.observe(container)
  kick.current()
  return () => {
    ro.disconnect()
    offPhotos()
    offDark()
    cancelAnimationFrame(st.raf)
    st.raf = 0
    st.sim?.stop()
  }
}
