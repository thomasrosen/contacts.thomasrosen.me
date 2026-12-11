import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Textarea } from '@/components/ui/textarea'

/**
 * A textarea bound to a Y.Text: edits are applied as minimal insert/delete operations,
 * so concurrent edits by several people merge character by character.
 * Remote changes keep the local cursor in place.
 */
export function YTextarea({
  ytext,
  onBeforeLocalEdit,
  ...props
}: { ytext: Y.Text; onBeforeLocalEdit?: (previous: string) => void } & Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(() => ytext.toString())
  const pendingSelection = useRef<[number, number] | null>(null)

  useEffect(() => {
    setValue(ytext.toString())
    const observer = (event: Y.YTextEvent, tr: Y.Transaction) => {
      const el = ref.current
      if (!tr.local && el && document.activeElement === el) {
        let start = el.selectionStart
        let end = el.selectionEnd
        let index = 0
        for (const d of event.delta) {
          if (d.retain) index += d.retain
          else if (d.insert != null) {
            const len = typeof d.insert === 'string' ? d.insert.length : 1
            if (index < start) start += len
            if (index < end) end += len
            index += len
          } else if (d.delete) {
            if (index < start) start -= Math.min(d.delete, start - index)
            if (index < end) end -= Math.min(d.delete, end - index)
          }
        }
        pendingSelection.current = [start, end]
      }
      setValue(ytext.toString())
    }
    ytext.observe(observer)
    return () => ytext.unobserve(observer)
  }, [ytext])

  useLayoutEffect(() => {
    const sel = pendingSelection.current
    if (sel && ref.current) ref.current.setSelectionRange(sel[0], sel[1])
    pendingSelection.current = null
  }, [value])

  const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value
    const prev = ytext.toString()
    let start = 0
    while (start < prev.length && start < next.length && prev[start] === next[start]) start++
    let endPrev = prev.length
    let endNext = next.length
    while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
      endPrev--
      endNext--
    }
    onBeforeLocalEdit?.(prev)
    ytext.doc!.transact(() => {
      if (endPrev > start) ytext.delete(start, endPrev - start)
      if (endNext > start) ytext.insert(start, next.slice(start, endNext))
    })
    setValue(next)
  }

  return <Textarea ref={ref} value={value} onChange={onChange} {...props} />
}
