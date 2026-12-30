import type { Ref } from 'react'

/**
 * The rectangle the mouse draws on the background of a drawing to choose everybody in it
 * (graph, family tree, org chart). Who draws it shows it and gives it its place.
 */
export function Choosing({ ref }: { ref: Ref<HTMLDivElement> }) {
  return <div ref={ref} data-slot="choosing" data-tree-ui className="pointer-events-none absolute z-10 hidden rounded-xs border border-blue-600/70 bg-blue-600/10" />
}
