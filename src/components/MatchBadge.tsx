import { Check, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Candidate } from '@/model/vcardImport'
import { cn } from '@/lib/utils'

/*
 * "87 %": how well a contact matches. Hovering (mouse, after a short delay) shows what was compared
 * until the pointer leaves; a click or tap pins it until the next click anywhere, which only closes
 * it (an invisible layer catches that click). The badge's own click never reaches the row around it.
 */

const HOVER_DELAY = 300

export function MatchBadge({ c }: { c: Candidate }) {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [state, setState] = useState<'hover' | 'pinned' | null>(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const pct = Math.round(c.score * 100)
  const toggle = () => {
    clearTimeout(timer.current)
    setState((s) => (s === 'pinned' ? null : 'pinned'))
  }
  return (
    <>
      <span
        ref={setAnchor}
        role="button"
        tabIndex={0}
        title=""
        className={cn(
          'inline-flex shrink-0 cursor-help items-center rounded-full px-1.5 py-px text-[10px] font-medium whitespace-nowrap tabular-nums',
          pct >= 100 ? 'bg-green-500/15 text-green-700 dark:text-green-400' : 'bg-orange-500/15 text-orange-700 dark:text-orange-400',
          state === 'pinned' && 'ring-1 ring-current',
        )}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse' || state === 'pinned') return
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setState('hover'), HOVER_DELAY)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return
          clearTimeout(timer.current)
          setState((s) => (s === 'hover' ? null : s))
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          toggle()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.stopPropagation()
          e.preventDefault()
          toggle()
        }}
      >
        {pct} %
      </span>
      {state && anchor && <MatchPopover anchor={anchor} c={c} pinned={state === 'pinned'} onClose={() => setState(null)} />}
    </>
  )
}

const WIDTH = 288

function MatchPopover({ anchor, c, pinned, onClose }: { anchor: HTMLElement; c: Candidate; pinned: boolean; onClose: () => void }) {
  // inside the dialog it belongs to, so clicks on it are not "outside" the dialog (which would close it)
  const host = (anchor.closest('[data-slot=dialog-content]') as HTMLElement | null) ?? document.body
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect()
    const h = host.getBoundingClientRect()
    const height = box.current?.offsetHeight ?? 0
    const left = Math.min(Math.max(8, a.left - h.left + a.width / 2 - WIDTH / 2), h.width - WIDTH - 8)
    const below = a.bottom - h.top + 6
    const top = below + height > h.height - 8 && a.top - h.top - 6 - height > 8 ? a.top - h.top - 6 - height : below
    setPos({ left, top })
  }, [anchor, host])
  const ids = c.evidence.filter((e) => e.label !== 'Name')
  const explanation =
    c.evidence[0]?.label === 'ID'
      ? 'Die vCard stammt aus diesem Adressbuch (gleiche ID).'
      : !ids.length
        ? 'Nur der Name ließ sich vergleichen: gleiche Schreibweise 100 %, sonst je nachdem, wie ähnlich (z. B. „Tom“ und „Thomas“).'
        : ids.some((e) => e.match)
          ? 'Eine gleiche E-Mail, Telefonnummer oder ein gleiches Social-Media-Profil zählt am meisten (75 %), dazu bis zu 15 % für den Namen und 10 % dafür, wie viele davon übereinstimmen.'
          : 'Ohne gleiche E-Mail, Telefonnummer oder Social Media zählt der Name (bis 90 %), minus 15 %, weil beide welche haben, aber keine gleich ist.'
  return createPortal(
    <>
      {pinned && (
        <div
          className="absolute inset-0 z-[60]"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        />
      )}
      <div
        ref={box}
        className={cn('absolute z-[61] grid gap-2 rounded-xl bg-popover p-3 text-left text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10', !pinned && 'pointer-events-none')}
        style={{ width: WIDTH, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-medium">{Math.round(c.score * 100)} % Übereinstimmung</p>
        <ul className="grid gap-1.5">
          {c.evidence.map((e, i) => (
            <li key={i} className="grid grid-cols-[1rem_1fr] gap-x-1.5">
              <span className={cn('mt-px', e.match >= 1 ? 'text-green-600 dark:text-green-400' : e.match > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground')}>
                {e.match >= 1 ? <Check className="size-3.5" strokeWidth={3} /> : e.match > 0 ? <span className="text-[10px] font-semibold">~</span> : <X className="size-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="font-medium">
                  {e.label}
                  {e.match > 0 && e.match < 1 && <span className="font-normal text-muted-foreground"> · {Math.round(e.match * 100)} % ähnlich</span>}
                  {e.match >= 1 && <span className="font-normal text-muted-foreground"> · gleich</span>}
                  {e.match === 0 && <span className="font-normal text-muted-foreground"> · verschieden</span>}
                </span>
                <span className="block truncate text-muted-foreground">vCard: {e.card}</span>
                {e.label !== 'ID' && <span className="block truncate text-muted-foreground">Kontakt: {e.contact}</span>}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">{explanation}</p>
      </div>
    </>,
    host,
  )
}
