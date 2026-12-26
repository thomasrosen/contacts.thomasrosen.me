import { tr } from '@/i18n'
import { Check, Copy, Quote } from '@/components/icons'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { useUi } from '@/state/ui'
import { floatSurface } from '../MainViewSwitch'

/** What is marked in a document: copied, or taken as the spot of a source (state/ui.ts, docPick). */
export function PickSpot({ m }: { m: Media }) {
  const pick = useUi((u) => u.docPick)
  const [marked, setMarked] = useState<{ words: string; page?: number; rects?: [number, number, number, number][]; start?: number; x: number; y: number } | null>(null)
  useEffect(() => {
    const read = () => {
      const s = getSelection(), root = document.querySelector('[data-document]')
      if (!s || s.isCollapsed || !s.rangeCount || !s.toString().trim() || !root?.contains(s.anchorNode) || !s.anchorNode?.parentElement?.closest('[data-doc-text]')) return setMarked(null)
      const range = s.getRangeAt(0), page = range.startContainer.parentElement?.closest<HTMLElement>('[data-page]'), at = page?.getBoundingClientRect(), last = range.getBoundingClientRect(), base = root.getBoundingClientRect()
      const round = (n: number) => Math.round(n * 100) / 100
      setMarked({
        words: s.toString().trim().replace(/\s+/g, ' ').slice(0, 500),
        ...(page && at ? { page: Number(page.dataset.page), rects: [...range.getClientRects()].filter((r) => r.width > 1 && r.bottom <= at.bottom + 1).slice(0, 40).map((r) => [round(((r.left - at.left) / at.width) * 100), round(((r.top - at.top) / at.height) * 100), round((r.width / at.width) * 100), round((r.height / at.height) * 100)]) } : {}),
        x: last.left + last.width / 2 - base.left,
        y: last.bottom - base.top,
      })
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(read, 200)
    }
    document.addEventListener('selectionchange', soon)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', soon)
    }
  }, [m.id])
  const done = () => {
    if (!marked || !pick) return
    const { words, page, rects, start } = marked
    pick.done({ words, at: { page, rects, start } })
    useUi.getState().set({ docPick: null, docSpot: { media: m.id, words, page, rects, start } })
    getSelection()?.removeAllRanges()
  }
  const button = 'flex h-10 items-center gap-2 rounded-full px-3.5 text-sm font-medium hover:bg-sidebar-accent [&_svg]:size-4'
  return (
    <>
      {/* while writing there is the bar of the editor, and the keyboard to copy */}
      {marked && (pick || !document.activeElement?.closest('.cm-editor')) && (
        <div className={cn('absolute z-20 flex -translate-x-1/2 rounded-full p-0.5', floatSurface)} style={{ left: marked.x, top: marked.y + 10 }} onPointerDown={(e) => e.preventDefault()}>
          <button className={button} onClick={() => void navigator.clipboard?.writeText(marked.words)}>
            <Copy /> {tr('common.copy')}
          </button>
          {pick && (
            <button className={cn(button, 'bg-primary text-primary-foreground hover:bg-primary/90')} onClick={done}>
              <Check /> {tr('pickSpot.as-source')}
            </button>
          )}
        </div>
      )}
      {pick && !marked && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--edge-b)+0.5rem)] z-20 flex justify-center pr-(--pane-r) pl-(--pane-l)">
          <span className={cn('pointer-events-auto flex h-11 items-center gap-2 rounded-full pr-1.5 pl-4 text-sm font-medium', floatSurface)}>
            <Quote className="size-4" /> {tr('common.mark-spot')}
            <button className="h-8 rounded-full bg-foreground/10 px-3 hover:bg-foreground/15" onClick={() => useUi.getState().set({ docPick: null })}>
              {tr('common.cancel')}
            </button>
          </span>
        </div>
      )}
    </>
  )
}
