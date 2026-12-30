import type { Ref } from 'react'
import { cn } from '@/lib/utils'

/**
 * The rectangle the mouse draws to choose everything in it: in every list and view (Picking.tsx), and in graph,
 * map, family tree and org chart, which do it themselves. Who draws it shows it and gives it its place.
 */
export function Choosing({ ref, className }: { ref: Ref<HTMLDivElement>; className?: string }) {
  return <div ref={ref} data-slot="choosing" data-tree-ui className={cn('pointer-events-none absolute z-10 hidden rounded-xs border border-blue-600/70 bg-blue-600/10', className)} />
}
