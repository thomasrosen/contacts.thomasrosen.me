import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GlassGroup } from '@/components/glass/GlassButton'
import { Check, Loader, Maximize, RotateCcwSquare, Sparkles, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { paperBench, setPaper, type PaperBench } from '@/model/paper'
import { HANDLES, isA4, isCorner, isSheet, paperMap, pull, ratioOf, turnPaper, type Corners, type Handle, type Paper } from '@/model/paperFit'
import type { XY } from '@/model/sheetFit'
import { Segmented } from '../calendar/segmented'
import { appleGreen } from '../Grouped'
import { HelpButton } from '../Help'
import { RoundButton, SheetDialog } from '../SheetDialog'

/*
 * Cutting a sheet of paper out of a photo by hand: its corners and some points on each edge are pulled to
 * where the paper ends, next to it the sheet is seen as it will look. Roughly is enough: then the app looks
 * for the exact edge around there.
 */

const whole = (air = 0): Corners => [[air, air], [100 - air, air], [100 - air, 100 - air], [air, 100 - air]]
/** So many pixels are quick to draw and enough to judge by. */
const LOOK = 600_000
/** The glass over the finger: how big, and how much bigger the photo is in it. */
const GLASS = 132, CLOSER = 3

export default function PaperEditor({ m, onClose }: { m: Media; onClose: () => void }) {
  const { user, compact } = useApp()
  const before = m.props.paper, [paper, setNow] = useState<Paper | undefined>(before)
  const [bench, setBench] = useState<PaperBench | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(!before)
  /** phone: only one of the two at a time */
  const [side, setSide] = useState<'edge' | 'sheet'>('edge')
  const ratio = m.w && m.h ? m.w / m.h : (bench?.ratio ?? 1)
  /** As it is now, with the shape that follows from it. */
  const set = (p: Paper) => setNow({ ...p, ratio: ratioOf(p, ratio, 1), auto: undefined })

  useEffect(() => {
    let alive = true, made: PaperBench | null = null
    void paperBench(m).then(async (b) => {
      if (!alive) return b?.stop()
      if (!b) return setFailed(true)
      made = b
      setBench(b)
      if (before) return
      const found = await b.find().catch(() => undefined)
      if (!alive) return
      setNow((p) => p ?? found ?? { corners: whole(8), ratio: ratioOf({ corners: whole(8) }, b.ratio, 1) })
      setBusy(false)
    }, () => alive && setFailed(true))
    return () => {
      alive = false
      made?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id])

  /** Around the corners as they are, if somebody moved them. */
  const find = async () => {
    if (!bench) return
    setBusy(true)
    const moved = paper && paper !== before && !paper.auto && isSheet(paper.corners, ratio)
    const found = await bench.find(moved ? paper.corners : undefined).catch(() => undefined)
    if (found) setNow(found)
    setBusy(false)
  }
  const good = !!paper && isSheet(paper.corners, ratio, 0.002)
  const save = () => {
    if (paper !== before && paper) setPaper(m, user, paper)
    onClose()
  }

  const tool = 'flex size-11 items-center justify-center disabled:opacity-40 [&_svg]:size-5.5'
  return (
    <SheetDialog onOpenChange={(o) => !o && onClose()} label={tr('paper.title')} foot className="sm:max-w-[min(72rem,calc(100vw-22rem))]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="grid h-16 shrink-0 grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2 px-3">
        <RoundButton title={tr('common.cancel')} onClick={onClose}>
          <X className="size-5" />
        </RoundButton>
        {compact ? (
          <Segmented label={tr('paper.title')} value={side} options={[{ value: 'edge', label: tr('paper.edge') }, { value: 'sheet', label: tr('common.document') }]} onChange={setSide} className="mx-auto w-full max-w-64" />
        ) : (
          <h2 className="truncate text-center text-lg/6 font-semibold">{tr('paper.title')}</h2>
        )}
        <HelpButton id="paper" size="lg" />
      </div>
      <div className="flex min-h-0 flex-1 gap-2 px-2">
        <div className={cn('relative min-h-0 min-w-0 flex-1', compact && side !== 'edge' && 'hidden')}>
          {failed ? <p className="flex size-full items-center justify-center px-6 text-center text-sm text-muted-foreground">{tr('common.file-missing')}</p> : <Edge m={m} ratio={ratio} paper={paper} onChange={set} />}
          {busy && !failed && (
            <GlassGroup className="pointer-events-none absolute top-2 left-1/2 z-10 h-9 -translate-x-1/2 gap-2 px-4 text-sm font-medium whitespace-nowrap">
              <Loader className="size-4 animate-spin" /> {tr('common.edge-searching')}
            </GlassGroup>
          )}
        </div>
        <div className={cn('relative min-h-0 min-w-0 flex-1', compact && side !== 'sheet' && 'hidden')}>
          <Look bench={bench} paper={good ? paper : undefined} />
        </div>
      </div>
      <div className="flex h-17 shrink-0 items-center gap-2 px-3">
        <GlassGroup className="h-11">
          <button className={tool} title={tr('paper.automatic')} aria-label={tr('paper.automatic')} disabled={!bench || busy} onClick={() => void find()}>
            <Sparkles />
          </button>
          <button className={tool} title={tr('common.turn-left')} aria-label={tr('common.turn-left')} disabled={!good} onClick={() => paper && setNow({ ...turnPaper(paper, -1), auto: undefined })}>
            <RotateCcwSquare />
          </button>
          <button className={tool} title={tr('common.whole-picture')} aria-label={tr('common.whole-picture')} onClick={() => set({ corners: whole(), ratio })}>
            <Maximize />
          </button>
        </GlassGroup>
        <span className="flex-1" />
        <Button className={cn('h-10 rounded-full px-5', appleGreen)} title={tr('common.done')} disabled={!good || busy} onClick={save}>
          <Check bold /> {tr('common.done')}
        </Button>
      </div>
      </div>
    </SheetDialog>
  )
}

/** The photo with the edge of the sheet on it. */
function Edge({ m, ratio, paper, onChange }: { m: Media; ratio: number; paper?: Paper; onChange: (p: Paper) => void }) {
  const src = useAnySrc(m, 1600), room = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** the handle that is held, and where it is (percent) */
  const [held, setHeld] = useState<{ i: number; at: XY } | null>(null)
  useLayoutEffect(() => {
    const el = room.current!
    const read = () => {
      const w = Math.min(el.clientWidth - 40, (el.clientHeight - 40) * ratio)
      setSize({ w, h: w / ratio })
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ratio])

  const at = paper && paperMap(paper), px = ([x, y]: XY) => `${((x / 100) * size.w).toFixed(1)},${((y / 100) * size.h).toFixed(1)}`
  const line = (from: Handle, to: Handle, n = 24) => Array.from({ length: n + 1 }, (_, i) => px(at!(from.u + ((to.u - from.u) * i) / n, from.v + ((to.v - from.v) * i) / n)))
  const corners = HANDLES.filter(isCorner), rim = at ? `M${corners.flatMap((c, i) => line(c, corners[(i + 1) % 4])).join('L')}Z` : ''
  const across = at ? [1, 2, 3].flatMap((i) => [line({ u: i / 4, v: 0 }, { u: i / 4, v: 1 }), line({ u: 0, v: i / 4 }, { u: 1, v: i / 4 })]) : []

  const grab = (e: React.PointerEvent<HTMLElement>, i: number) => {
    if (!paper || e.button) return
    e.preventDefault()
    const el = e.currentTarget, from = box.current!.getBoundingClientRect(), h = HANDLES[i], start = at!(h.u, h.v)
    // it stays under the finger where that took hold of it
    const off = [e.clientX - from.x - (start[0] / 100) * from.width, e.clientY - from.y - (start[1] / 100) * from.height]
    el.setPointerCapture(e.pointerId)
    setHeld({ i, at: start })
    const move = (p: PointerEvent) => {
      const to: XY = [Math.max(0, Math.min(100, ((p.clientX - from.x - off[0]) / from.width) * 100)), Math.max(0, Math.min(100, ((p.clientY - from.y - off[1]) / from.height) * 100))]
      setHeld({ i, at: to })
      onChange(pull(paper, h, to))
    }
    const end = () => {
      setHeld(null)
      el.removeEventListener('pointermove', move)
    }
    el.addEventListener('pointermove', move)
    for (const kind of ['pointerup', 'pointercancel']) el.addEventListener(kind, end, { once: true })
  }
  return (
    <div ref={room} className="flex size-full touch-none items-center justify-center overflow-hidden rounded-2xl bg-background ring-1 ring-black/10 select-none dark:ring-white/10">
      <div ref={box} className="relative shrink-0" style={{ width: size.w, height: size.h }}>
        {src && <img src={src} alt="" draggable={false} className="pointer-events-none size-full" />}
        {at && (
          <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
            <path d={`M0,0H${size.w}V${size.h}H0Z${rim}`} fillRule="evenodd" className="fill-black/50" />
            {across.map((l, i) => <polyline key={i} points={l.join(' ')} fill="none" stroke="#0a84ff" strokeWidth="1" opacity={held ? 0.55 : 0.3} />)}
            <path d={rim} fill="none" stroke="#0a84ff" strokeWidth="2" strokeLinejoin="round" />
          </svg>
        )}
        {at &&
          HANDLES.map((h, i) => {
            const [x, y] = at(h.u, h.v), corner = isCorner(h)
            return (
              <button
                key={i}
                aria-label={corner ? tr('paper.corner') : tr('paper.point')}
                className={cn('sheet-corner absolute touch-none -translate-1/2', !corner && 'is-between after:hidden', held?.i === i && 'is-chosen')}
                style={{ left: `${x}%`, top: `${y}%` }}
                onPointerDown={(e) => grab(e, i)}
              />
            )
          })}
      </div>
      {held && src && (
        // what the finger covers, in the corner it is not in
        <div className={cn('pointer-events-none absolute top-2 z-10 overflow-hidden rounded-full shadow-lg ring-3 ring-white', held.at[0] < 50 ? 'right-2' : 'left-2')} style={{ width: GLASS, height: GLASS, background: `#000 url("${src}") no-repeat ${GLASS / 2 - (held.at[0] / 100) * size.w * CLOSER}px ${GLASS / 2 - (held.at[1] / 100) * size.h * CLOSER}px / ${size.w * CLOSER}px ${size.h * CLOSER}px` }}>
          <span className="absolute top-1/2 left-1/2 h-6 w-px -translate-1/2 bg-[#0a84ff]" />
          <span className="absolute top-1/2 left-1/2 h-px w-6 -translate-1/2 bg-[#0a84ff]" />
        </div>
      )}
    </div>
  )
}

/** The sheet as it will look, drawn anew while the edge is pulled. */
function Look({ bench, paper }: { bench: PaperBench | null; paper?: Paper }) {
  const canvas = useRef<HTMLCanvasElement>(null), [drawn, setDrawn] = useState(0)
  /** only the newest counts: one is drawn, one waits */
  const wants = useRef<Paper | undefined>(undefined), busy = useRef(false)
  useEffect(() => {
    if (!bench || !paper) return
    wants.current = paper
    if (busy.current) return
    busy.current = true
    void (async () => {
      while (wants.current) {
        const one = wants.current
        wants.current = undefined
        const picture = await bench.draw(one, LOOK), el = canvas.current
        if (!picture || !el) continue
        el.width = picture.width
        el.height = picture.height
        el.getContext('2d')!.drawImage(picture, 0, 0)
        picture.close()
        setDrawn(one.ratio)
      }
    })()
      // closed meanwhile
      .catch(() => {})
      .finally(() => (busy.current = false))
  }, [bench, paper])
  return (
    <div className="[container-type:size] flex size-full items-center justify-center rounded-2xl bg-background ring-1 ring-black/10 dark:ring-white/10">
      {!drawn && <Loader className="absolute size-6 animate-spin text-muted-foreground" />}
      <canvas ref={canvas} role="img" aria-label={tr('common.document')} className={cn('bg-white shadow-lg ring-1 ring-black/10', !drawn && 'invisible')} style={drawn ? { width: `min(100cqw - 2.5rem, (100cqh - 2.5rem) * ${drawn})`, aspectRatio: drawn } : undefined} />
      {!!drawn && isA4(drawn) && <GlassGroup className="pointer-events-none absolute right-2 bottom-2 h-8 px-3 text-xs font-medium">DIN A4</GlassGroup>}
    </div>
  )
}
