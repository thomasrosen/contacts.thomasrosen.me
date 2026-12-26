import { tr } from '@/i18n'
import type * as Y from 'yjs'
import { FONT_FAMILY, breakLines, textWidth } from '@/lib/textWidth'
import { generationName, pathData, TREE, type TreeLayout, type TreePath } from '@/model/familyTree'
import { currentPhoto, displayName, getThing, initials } from '@/model/ops'
import { nameList } from '@/model/relatives'

/*
 * The family tree as a list of shapes, in the places and sizes of the screen (FamilyTree.tsx), for
 * files of it: drawn to a picture (image.ts) or a PDF (pdf.ts).
 */

export type Ink = 'ground' | 'text' | 'muted' | 'line' | 'white'
export type Shape =
  | { kind: 'path'; d: string; width: number; dash?: number[]; fill?: boolean }
  | { kind: 'circle'; x: number; y: number; r: number }
  /** circle behind initials */
  | { kind: 'blank'; x: number; y: number; r: number }
  | { kind: 'photo'; id: string; x: number; y: number; r: number }
  /** y: where the letters stand */
  | { kind: 'text'; x: number; y: number; text: string; size: number; weight: 400 | 500 | 600; ink: Ink; align: 'start' | 'middle' }
/** What belongs together, in reading order. For screen readers: the name in one piece, what picture and lines say; decor: left out. */
export type Part = { role: 'decor' | 'heading' | 'person'; shapes: Shape[]; name?: string; says?: string; faint?: boolean }
export type Scene = { title: string; x: number; y: number; width: number; height: number; parts: Part[] }

/** About two people of room around the outermost ones; the generations are in it on the left. */
const MARGIN = { x: TREE.SLOT * 2, y: 200 }
export const fontOf = (weight: number, size: number) => `${weight} ${size}px ${FONT_FAMILY}`
const DASH: Record<TreePath['style'], number[] | undefined> = { solid: undefined, dashed: [7, 5], dotted: [1.5, 4] }

/** Where letters of a size stand in a line of text that begins at `top`. */
const baseline = (top: number, line: number, size: number) => top + line / 2 + size * 0.355
const shorten = (text: string, font: string, max: number) => {
  if (textWidth(text, font) <= max) return text
  let s = text
  while (s && textWidth(s + '…', font) > max) s = s.slice(0, -1)
  return s.trimEnd() + '…'
}

export function sceneOf(doc: Y.Doc, l: TreeLayout): Scene {
  const { R, LINE } = TREE
  const people = [...l.nodes.values()]
  const bottomOf = (n: (typeof people)[number]) => n.y + R + 14 + LINE * (n.name.length + (n.years ? 1 : 0))
  const left = Math.min(...people.map((n) => n.x)) - TREE.SLOT / 2, right = Math.max(...people.map((n) => n.x)) + TREE.SLOT / 2
  const top = Math.min(...people.map((n) => n.y)) - R, bottom = Math.max(...people.map(bottomOf))
  const parts: Part[] = []

  // lines, and what is written on them
  const lines: Part = { role: 'decor', shapes: l.paths.map((p) => ({ kind: 'path', d: pathData(p), width: 2, dash: DASH[p.style], fill: p.blob })) }
  for (const t of l.texts) {
    const rows = [t.text, ...(t.sub ? [t.sub] : [])]
    rows.forEach((text, i) => lines.shapes.push({ kind: 'text', x: t.x, y: baseline(t.y - 13 * (rows.length - i), 13, 10), text: shorten(text, fontOf(400, 10), t.width), size: 10, weight: 400, ink: 'muted', align: 'middle' }))
  }
  parts.push(lines)

  const names = (ids: string[]) => nameList(doc, ids)
  const known = (id: string) => l.nodes.has(id) && !l.nodes.get(id)!.unknown
  const about = (id: string) => {
    const parents = l.links.parents.filter(([p, c]) => c === id && known(p)).map(([p]) => p)
    const partners = l.links.couples.filter(([a, b]) => (a === id || b === id) && known(a) && known(b)).map(([a, b]) => (a === id ? b : a))
    return [parents.length ? tr('treeScene.child-of', { parents: names(parents) }) : '', partners.length ? tr('treeScene.together-with', { partners: names(partners) }) : ''].filter(Boolean).join(', ')
  }

  for (const [r, row] of l.rows.entries()) {
    const generation = tr('treeScene.generation-n', { gen: generationName(row.gen) })
    const text = [
      { text: row.gen ? generation : tr('common.newest-generation', { generation }), weight: 500 as const, ink: 'text' as const },
      ...(row.years ? [row.years[0] === row.years[1] ? String(row.years[0]) : row.years.join('–')] : []).concat(row.names.length ? breakLines(row.names.join(', '), fontOf(400, 13), MARGIN.x - 80) : []).map((text) => ({ text, weight: 400 as const, ink: 'muted' as const })),
    ]
    parts.push({ role: 'heading', shapes: text.map((t, i) => ({ kind: 'text', x: left - MARGIN.x + 40, y: baseline(row.y - (text.length * 18) / 2 + i * 18, 18, 13), size: 13, align: 'start', ...t })) })
    for (const n of people.filter((n) => n.row === r).sort((a, b) => a.x - b.x)) {
      const shapes: Shape[] = []
      const words = [...n.name, ...(n.years ? [n.years] : [])]
      words.forEach((text, i) => {
        const years = i >= n.name.length
        shapes.push({ kind: 'text', x: n.x, y: baseline(n.y + R + 8 + LINE * i, LINE, years ? 11 : 13), text, size: years ? 11 : 13, weight: years ? 400 : 500, ink: years || n.unknown ? 'muted' : 'text', align: 'middle' })
      })
      if (n.unknown) {
        shapes.push({ kind: 'circle', x: n.x, y: n.y, r: R - 1 })
        shapes.push({ kind: 'text', x: n.x, y: n.y + 7, text: '?', size: 20, weight: 600, ink: 'muted', align: 'middle' })
        parts.push({ role: 'decor', shapes })
        continue
      }
      const t = getThing(doc, n.id)
      const photo = currentPhoto(t)
      if (photo) shapes.push({ kind: 'photo', id: photo, x: n.x, y: n.y, r: R })
      else shapes.push({ kind: 'blank', x: n.x, y: n.y, r: R }, { kind: 'text', x: n.x, y: n.y + 22.8 * 0.355, text: initials(t), size: 22.8, weight: 600, ink: 'white', align: 'middle' })
      parts.push({ role: 'person', shapes, faint: n.guest, name: [displayName(t), n.years].filter(Boolean).join(' '), says: about(n.id) || tr('treeScene.picture-of', { t: displayName(t) }) })
    }
  }
  return { title: tr('treeScene.title', { name: l.family.name }), x: left - MARGIN.x, y: top - MARGIN.y, width: right - left + MARGIN.x * 2, height: bottom - top + MARGIN.y * 2, parts }
}

// ---------------------------------------------------------------- colours

const hex = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).padStart(2, '0')
/** oklch(L 0 0) as #rrggbb. */
function grey(L: number) {
  const x = L ** 3
  return '#' + hex(x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055).repeat(3)
}
/** blank: the circle behind initials, from top to bottom; faint: how much of someone only shown for a connection is seen. */
export type Colours = Record<Ink, string> & { blank: readonly [string, string]; faint: number }
/** zinc-300, zinc-500 */
const BLANK = ['#d4d4d8', '#71717b'] as const
/** The colours of index.css (--foreground, --muted-foreground, --tree-line), whatever the screen shows now; contrast: only black and white. */
export const COLOURS: Record<'light' | 'dark' | 'contrast', Colours> = {
  light: { ground: '#fcfcfc', text: grey(0.145), muted: grey(0.556), line: grey(0.145 * 0.48 + 0.52), white: '#ffffff', blank: BLANK, faint: 0.75 },
  dark: { ground: '#111111', text: grey(0.985), muted: grey(0.708), line: grey(0.985 * 0.48 + 0.145 * 0.52), white: '#ffffff', blank: BLANK, faint: 0.75 },
  contrast: { ground: '#ffffff', text: '#000000', muted: '#000000', line: '#000000', white: '#ffffff', blank: ['#000000', '#000000'], faint: 1 },
}

// ---------------------------------------------------------------- pictures

/** The photos of a scene; those that can't be loaded are left out (a blank circle then). */
export async function photosOf(scene: Scene, photoSrc: (id: string) => Promise<string | null | undefined>): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>()
  const ids = new Set(scene.parts.flatMap((p) => p.shapes.flatMap((s) => (s.kind === 'photo' ? [s.id] : []))))
  await Promise.all(
    [...ids].map(async (id) => {
      const src = await photoSrc(id).catch(() => null)
      if (!src) return
      const img = new Image()
      img.src = src
      await img.decode().then(() => out.set(id, img), () => {})
    }),
  )
  return out
}
/** Fill a square with a picture, as object-fit: cover does. */
export function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number) {
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, x, y, size, size)
}
