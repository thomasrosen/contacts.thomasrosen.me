import { useEffect, useRef } from 'react'
import type { Laid } from '@/model/sheetLaid'
import { foldSnap } from '../foldedMap'

/** The map on a picture as a small folded one, like its icon on the big map. */
export function FoldedMap({ l, size }: { l: Laid; size: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = foldSnap(l, size)
    // not where the photo flies out of
    delete el.dataset.media
    ref.current?.replaceChildren(el)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l.key, size])
  return <span ref={ref} className="flex shrink-0 items-center justify-center" style={{ minWidth: size, minHeight: size }} />
}
