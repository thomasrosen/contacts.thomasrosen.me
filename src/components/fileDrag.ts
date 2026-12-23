import { create } from 'zustand'

/*
 * Files dragged in from outside. Every place that takes files reports each `dragover` here, so
 * exactly one of them shows its frame at a time: the one under the pointer.
 */

/** What is being dragged. Browsers only tell the types before the drop, and not every one (unknown). */
export type DragKind = 'image' | 'vcard' | 'other' | 'unknown'

const VCARD_TYPE = /^text\/(x-)?(vcard|directory)/i

export const isVCard = (f: File) => VCARD_TYPE.test(f.type) || /\.(vcf|vcard)$/i.test(f.name)
export const isImage = (f: File) => f.type.startsWith('image/')

export const hasFiles = (dt: DataTransfer | null): dt is DataTransfer => !!dt && [...dt.types].includes('Files')

export function dragKind(dt: DataTransfer): DragKind {
  const types = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.type)
  if (types.some((t) => VCARD_TYPE.test(t))) return 'vcard'
  if (types.some((t) => t.startsWith('image/'))) return 'image'
  return types.length && types.every(Boolean) ? 'other' : 'unknown'
}

type Drag = { zone: string; kind: DragKind } | null
const useDrag = create<{ drag: Drag }>(() => ({ drag: null }))
let timer: ReturnType<typeof setTimeout> | undefined

export function dragEnd() {
  clearTimeout(timer)
  if (useDrag.getState().drag) useDrag.setState({ drag: null })
}

export function dragOver(zone: string, kind: DragKind) {
  clearTimeout(timer)
  const cur = useDrag.getState().drag
  if (cur?.zone !== zone || cur.kind !== kind) useDrag.setState({ drag: { zone, kind } })
}

/** The pointer left the window (Safari also says so between two elements: then the next `dragover` keeps it). */
export function dragLeft() {
  clearTimeout(timer)
  timer = setTimeout(dragEnd, 150)
}

/** What is being dragged over this zone right now. */
export const useDragOver = (zone: string) => useDrag((s) => (s.drag?.zone === zone ? s.drag.kind : null))
