import { GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { AddComment, ZoomIn, ZoomOut } from '@/components/icons'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { findWords } from '@/model/documents'
import type { Media, TextPart } from '@/model/media'
import { mediaFile } from '@/model/mediaStore'
import { textNow, useMediaTexts } from '@/model/mediaText'
import { openPdf, pdfjs } from '@/model/pdf'
import { useUi } from '@/state/ui'
import { CommentLayer } from '../comments/Comments'
import { controlColumn } from '../MainViewSwitch'
import { Loading } from './DocumentPage'

type Rect = [x: number, y: number, w: number, h: number]

/** A PDF, page below page; its words can be marked. Opened from a source it starts at that spot. */
export function PdfView({ m }: { m: Media }) {
  const [pages, setPages] = useState<{ page: PDFPageProxy; ratio: number }[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1), [commenting, setCommenting] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    let pdf: PDFDocumentProxy | undefined, on = true
    void (async () => {
      pdf = await openPdf(await mediaFile(m))
      const list = []
      for (let n = 1; n <= pdf.numPages && on; n++) {
        const page = await pdf.getPage(n), { width, height } = page.getViewport({ scale: 1 })
        list.push({ page, ratio: width / height })
      }
      if (on) setPages(list)
    })().catch(() => on && setFailed(true))
    return () => {
      on = false
      void pdf?.loadingTask.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready])
  useLayoutEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const wide = Math.min(width, 900) * zoom
  return (
    <div ref={box}>
      {failed ? <p className="py-24 text-center text-muted-foreground">{tr('common.file-missing')}</p> : !pages || !width ? <Loading /> : pages.map(({ page, ratio }) => <Page key={page.pageNumber} m={m} page={page} width={wide} height={wide / ratio} commenting={commenting} onCommented={() => setCommenting(false)} />)}
      <GlassGroup className={cn(controlColumn, 'fixed')}>
        <button className={cn('flex items-center justify-center text-comment', commenting && 'bg-comment/30')} title={commenting ? tr('comments.tap-spot') : tr('notes.add')} aria-label={tr('notes.add')} aria-pressed={commenting} onClick={() => setCommenting(!commenting)}>
          <AddComment />
        </button>
        <button className="flex items-center justify-center" title={tr('common.bigger')} aria-label={tr('common.bigger')} onClick={() => setZoom((z) => Math.min(4, z * 1.25))}>
          <ZoomIn />
        </button>
        <button className="flex items-center justify-center" title={tr('common.smaller')} aria-label={tr('common.smaller')} onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}>
          <ZoomOut />
        </button>
      </GlassGroup>
    </div>
  )
}

function Page({ m, page, width, height, commenting, onCommented }: { m: Media; page: PDFPageProxy; width: number; height: number; commenting: boolean; onCommented: () => void }) {
  const n = page.pageNumber
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(n === 1)
  const [ready, setReady] = useState(0)
  const spot = useUi((u) => (u.docSpot?.media === m.id ? u.docSpot : null))
  const here = !!spot && (spot.page ?? 1) === n
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px' })
    io.observe(root.current!)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(devicePixelRatio, 2) })
    const c = document.createElement('canvas')
    c.width = viewport.width
    c.height = viewport.height
    const task = page.render({ canvas: c, viewport, background: '#ffffff' })
    let on = true
    task.promise.then(
      () => {
        const to = canvas.current
        if (!on || !to) return
        to.width = c.width
        to.height = c.height
        to.getContext('2d')!.drawImage(c, 0, 0)
      },
      () => {},
    )
    return () => {
      on = false
      task.cancel()
    }
  }, [near, page, width])
  useEffect(() => {
    if (!near) return
    let on = true
    const el = layer.current!
    void (async () => {
      const { TextLayer } = await pdfjs()
      if (!on) return
      el.replaceChildren()
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
      el.style.setProperty('--total-scale-factor', String(viewport.scale))
      await new TextLayer({ textContentSource: page.streamTextContent(), container: el, viewport }).render()
      if (on) setReady((x) => x + 1)
    })().catch(() => {})
    return () => {
      on = false
    }
  }, [near, page, width])

  // a scanned page: the lines that were read lie over it
  useMediaTexts()
  const lines = near ? (textNow(m.id)?.parts ?? []).filter((p): p is TextPart & { at: Rect } => p.page === n && !!p.at) : []

  const [marks, setMarks] = useState<Rect[]>([])
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect
    setMarks(here && spot ? (spot.rects ?? marksOf(root.current!, layer.current!, spot.words ?? '', lines)) : [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here, spot, ready, lines.length])
  const came = useRef<unknown>(null)
  useEffect(() => {
    if (!here || came.current === spot) return
    if (marks.length) came.current = spot
    const to = root.current!.querySelector('[data-spot]') ?? root.current!
    to.scrollIntoView({ block: marks.length ? 'center' : 'start' })
  }, [here, spot, marks])

  return (
    <div ref={root} data-page={n} className="relative mx-auto mb-4 bg-white shadow-md" style={{ width, height }}>
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {marks.map((r, i) => (
        <span key={i} data-spot className="absolute rounded-[3px] bg-yellow-300/50 mix-blend-multiply" style={{ left: `${r[0]}%`, top: `${r[1]}%`, width: `${r[2]}%`, height: `${r[3]}%` }} />
      ))}
      <div ref={layer} data-doc-text className="textLayer" />
      {lines.length > 0 && (
        <div data-doc-text className="absolute inset-0 text-transparent select-text">
          {lines.map((l, i) => (
            <span key={i} className="absolute block overflow-hidden text-justify whitespace-nowrap [text-align-last:justify]" style={{ left: `${l.at[0]}%`, top: `${l.at[1]}%`, width: `${l.at[2]}%`, height: `${l.at[3]}%`, fontSize: (l.at[3] / 100) * height * 0.8, lineHeight: `${(l.at[3] / 100) * height}px` }}>
              {l.text}{' '}
            </span>
          ))}
        </div>
      )}
      <CommentLayer on={m.id} spot={{ page: n }} filter={(at) => at.page === n} adding={commenting} onAdded={onCommented} />
    </div>
  )
}

/** Where words stand on a page, in percent of it. */
function marksOf(root: HTMLElement, layer: HTMLElement, words: string, lines: { text: string; at: Rect }[]): Rect[] {
  if (!words) return []
  const nodes: { node: Text; from: number }[] = []
  let text = ''
  for (const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT); w.nextNode(); ) {
    nodes.push({ node: w.currentNode as Text, from: text.length })
    text += (w.currentNode as Text).data + ' '
  }
  const hit = findWords(text, words) ?? words.split(/\s+/).map((w) => findWords(text, w)).find(Boolean)
  if (!hit) return lines.filter((l) => findWords(l.text, words)).map((l) => l.at)
  const at = (i: number) => {
    const x = nodes.findLast((y) => y.from <= i)!
    return [x.node, Math.min(i - x.from, x.node.length)] as const
  }
  const range = document.createRange(), base = root.getBoundingClientRect()
  range.setStart(...at(hit.from))
  range.setEnd(...at(hit.to - 1))
  range.setEnd(range.endContainer, Math.min(range.endOffset + 1, (range.endContainer as Text).length))
  return [...range.getClientRects()].filter((r) => r.width > 1).map((r) => [((r.left - base.left) / base.width) * 100, ((r.top - base.top) / base.height) * 100, (r.width / base.width) * 100, (r.height / base.height) * 100])
}
