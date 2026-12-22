import { Check, ChevronDown, Eye, LocateFixed, Minus, Plus, TreeDeciduous, Users } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { familiesOf, lifeSpan, TREE, treeLayout, type Family, type TreeLayout, type TreeNode } from '@/model/familyTree'
import { addLink, createThing, displayName, getThing } from '@/model/ops'
import { parentCategories } from '@/model/kinship'
import { KIND } from '@/model/schema'
import { throttledSave, useUi, type TreeCam } from '@/state/ui'
import { controlColumn, floatPill, MainViewNav, toolbarRight } from './MainViewSwitch'
import { PersonContextMenu, pointOf } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { onTreeFocus, peekTreeFocus, takeTreeFocus } from './treeFocus'

/*
 * The family tree (Stammbaum) of one family: generations as rows (newest at the bottom), partners
 * side by side, children below the middle of their parents. Moved like the graph: drag, wheel or
 * two fingers; zoom with pinch, Ctrl/Cmd + wheel or the buttons. Layout: src/model/familyTree.ts.
 */

const saveCamera = throttledSave('treeCamera')
type Cam = { x: number; y: number; k: number }
const MIN_K = 0.15, MAX_K = 2.5
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

export function FamilyTree() {
  const { doc, user, selection, clickThing, compact, sheetSnap, openCategories } = useApp()
  useDocVersion(doc, { throttleMs: 300 })
  const anchor = useUi((u) => u.treeAnchor)
  const opts = useUi((u) => u.treeOptions)
  const set = useUi((u) => u.set)
  const { list, byPerson } = familiesOf(doc)
  const family = byPerson.get(anchor) ?? byPerson.get(user) ?? list[0]
  const layout = family ? treeLayout(doc, family, opts) : null

  // always from the store's latest state, so two quick toggles don't undo each other
  const setOpt = (k: 'past' | 'dates', v: boolean) => set({ treeOptions: { ...useUi.getState().treeOptions, [k]: v } })
  const toggle = (k: 'past' | 'dates') => setOpt(k, !useUi.getState().treeOptions[k])
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const [cam, setCamState] = useState<Cam>(() => useUi.getState().treeCamera ?? { x: 0, y: 0, k: 1 })
  const camRef = useRef(cam)
  const [animate, setAnimate] = useState(false)
  const familyId = family?.id ?? ''
  const setCam = useCallback(
    (c: Cam, animated = false) => {
      camRef.current = c
      setAnimate(animated)
      setCamState(c)
      saveCamera({ ...c, family: familyId } satisfies TreeCam)
    },
    [familyId],
  )

  // the part of the screen that isn't covered by toolbar, editor card or sheet
  const open = selection.kind !== 'none'
  const view = () => {
    const top = compact ? 140 : 80
    const right = !compact && open ? 26 * 16 + 12 + 60 : 76
    const bottom = compact && open ? (sheetSnap === 'peek' ? 100 : size.h / 2) : 24
    const left = 16
    return { left, top, w: Math.max(100, size.w - left - right), h: Math.max(100, size.h - top - bottom) }
  }
  /** All of the family if it fits readably; else its top, or you if you're in it. */
  const fit = (animated = true) => {
    if (!layout || !size.w) return
    const v = view()
    const k = clampK(Math.max(compact ? 0.55 : 0.4, Math.min(1, v.w / layout.width, v.h / layout.height)))
    const me = layout.nodes.get(user)
    if ((layout.width * k > v.w || layout.height * k > v.h) && me) return focus(me, animated, k)
    setCam({ k, x: v.left + (v.w - layout.width * k) / 2, y: v.top + Math.max(0, (v.h - layout.height * k) / 2) }, animated)
  }
  const focus = (n: TreeNode, animated = true, zoom?: number) => {
    const v = view()
    const k = zoom ?? Math.max(camRef.current.k, 0.9)
    setCam({ k, x: v.left + v.w / 2 - n.x * k, y: v.top + v.h / 2 - n.y * k }, animated)
  }

  // a new family: where it was looked at last, else all of it; a requested person: centred
  const [focusTick, setFocusTick] = useState(0)
  useEffect(() => {
    return onTreeFocus(() => setFocusTick((t) => t + 1))
  }, [])
  const shownFamily = useRef<string | null>(null)
  useEffect(() => {
    if (!layout || !size.w) return
    const pending = peekTreeFocus()
    const want = pending ? layout.nodes.get(pending) : undefined
    if (want) {
      takeTreeFocus()
      shownFamily.current = familyId
      focus(want, shownFamily.current === familyId && camRef.current.k > 0)
      return
    }
    if (shownFamily.current === familyId) return
    const first = shownFamily.current === null
    shownFamily.current = familyId
    const saved = useUi.getState().treeCamera
    if (first && saved?.family === familyId) return setCam(saved)
    fit(!first)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyId, layout, size.w > 0, focusTick])

  // ------------------------------------------------------------------ moving and zooming
  const zoomAt = (f: number, px?: number, py?: number, animated = false) => {
    const c = camRef.current
    const k = clampK(c.k * f)
    const x0 = px ?? size.w / 2, y0 = py ?? size.h / 2
    setCam({ k, x: x0 - ((x0 - c.x) * k) / c.k, y: y0 - ((y0 - c.y) * k) / c.k }, animated)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('[data-tree-ui]')) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        const c = camRef.current
        const k = clampK(c.k * Math.exp(-e.deltaY * 0.01))
        const px = e.clientX - r.left, py = e.clientY - r.top
        setCam({ k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k })
      } else {
        const c = camRef.current
        const f = e.deltaMode === 1 ? 16 : 1
        setCam({ ...c, x: c.x - e.deltaX * f, y: c.y - e.deltaY * f })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setCam])

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ moved: boolean; x: number; y: number; cam: Cam; dist?: number; cx?: number; cy?: number } | null>(null)
  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const startGesture = (moved: boolean) => {
    const ps = [...pointers.current.values()]
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
    drag.current = { moved, x: cx, y: cy, cam: camRef.current, dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : undefined, cx, cy }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-tree-ui]')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    pointers.current.set(e.pointerId, local(e))
    setAnimate(false)
    // a second finger: pinch (and no click at the end)
    startGesture(pointers.current.size > 1)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !drag.current) return
    pointers.current.set(e.pointerId, local(e))
    const ps = [...pointers.current.values()]
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
    const d = drag.current
    if (!d.moved) {
      if (Math.hypot(cx - d.x, cy - d.y) < 5) return
      d.moved = true
      ref.current?.setPointerCapture(e.pointerId)
    }
    let k = d.cam.k
    if (ps.length > 1 && d.dist) k = clampK(d.cam.k * (Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / d.dist))
    // the point under the fingers stays under them
    setCam({ k, x: cx - ((d.x - d.cam.x) * k) / d.cam.k, y: cy - ((d.y - d.cam.y) * k) / d.cam.k })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return
    // one finger of two lifted: go on moving with the other
    if (pointers.current.size) startGesture(true)
  }

  // ------------------------------------------------------------------ what is shown
  const selected = new Set(selection.kind === 'things' ? selection.ids : [])
  const me = layout?.nodes.get(user)
  const t = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`

  return (
    <PersonContextMenu
      resolve={(e) => {
        const id = pointOf(e)?.target?.closest<HTMLElement>('[data-person]')?.dataset.person
        return id ? [id] : null
      }}
      onOpen={() => {
        pointers.current.clear()
        drag.current = null
      }}
    >
      <div
        ref={ref}
        className="relative h-full w-full touch-none overflow-clip select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          // the end of a drag is no click on a person
          if (drag.current?.moved) {
            e.stopPropagation()
            e.preventDefault()
          }
          if (!pointers.current.size) drag.current = null
        }}
      >
        {layout ? (
          <>
            <Generations layout={layout} cam={cam} height={size.h} short={compact} />
            <div
              className={cn('absolute top-0 left-0 origin-top-left', animate && 'transition-transform duration-500 ease-out')}
              style={{ transform: t, width: layout.width, height: layout.height }}
            >
              <Lines layout={layout} />
              {[...layout.nodes.values()].map((n) => (
                <Person key={n.id} n={n} selected={selected.has(n.id)} onClick={(e) => clickThing(n.id, e.metaKey || e.ctrlKey || e.shiftKey)} />
              ))}
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <TreeDeciduous className="size-10 text-muted-foreground" />
            <p className="font-medium">Noch keine Familien</p>
            <p className="max-w-96 text-sm text-muted-foreground">
              Ein Stammbaum entsteht aus Verbindungen, deren Kategorie eine Art hat: Elternteil, Kind, Geschwister, Paar oder Verwandt.
            </p>
            <Button variant="secondary" onClick={openCategories} data-tree-ui>
              Kategorien verwalten…
            </Button>
          </div>
        )}

        <div data-tree-ui className={cn('pointer-events-none absolute top-3 left-(--edge-l) flex gap-2 [&>*]:pointer-events-auto', compact ? 'flex-nowrap' : 'flex-wrap', toolbarRight)} style={{ top: 'var(--toolbar-top)' }}>
          <MainViewNav />
          {family && <FamilyPicker families={list} current={family} onPick={(f) => set({ treeAnchor: f.members.includes(user) ? user : f.members[0] })} />}
          <Popover>
            <PopoverTrigger render={<Button variant="secondary" className={cn(floatPill, compact && 'w-12 shrink-0 px-0')} title="Ansicht" />}>
              <Eye />
              {!compact && 'Ansicht'}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)] p-3">
              <p className="mb-1 text-sm font-medium">Ansicht</p>
              <p className="mb-3 text-xs text-muted-foreground">Die Familie und aktuelle Paare sind immer zu sehen. Gilt nur in diesem Browser.</p>
              <div className="mb-3 flex cursor-pointer items-center justify-between gap-3 text-sm" onClick={(e) => (e.target as HTMLElement).closest('[data-slot=switch]') || toggle('past')}>
                <span>
                  Vergangene Paare
                  <span className="block text-xs text-muted-foreground">Ex, geschieden (gestrichelt)</span>
                </span>
                <Switch checked={opts.past} onCheckedChange={(v) => setOpt('past', v)} />
              </div>
              <div className="flex cursor-pointer items-center justify-between gap-3 text-sm" onClick={(e) => (e.target as HTMLElement).closest('[data-slot=switch]') || toggle('dates')}>
                <span>
                  Dates
                  <span className="block text-xs text-muted-foreground">Paar-Kategorien mit „date“ im Namen, z. B. „datet“, „hat gedatet“ (gepunktet)</span>
                </span>
                <Switch checked={opts.dates} onCheckedChange={(v) => setOpt('dates', v)} />
              </div>
            </PopoverContent>
          </Popover>
        </div>
        {layout && (
          <div data-tree-ui className={controlColumn}>
            <Button variant="ghost" size="icon" className="rounded-none" title="Vergrößern" onClick={() => zoomAt(1.25, undefined, undefined, true)}>
              <Plus />
            </Button>
            <Button variant="ghost" size="icon" className="rounded-none" title="Verkleinern" onClick={() => zoomAt(0.8, undefined, undefined, true)}>
              <Minus />
            </Button>
            <Button variant="ghost" size="icon" className={cn('rounded-none', !me && 'opacity-40')} disabled={!me} title={me ? 'Mich finden' : 'Du bist nicht in dieser Familie'} onClick={() => me && focus(me)}>
              <LocateFixed />
            </Button>
            <Button variant="ghost" size="icon" className="rounded-none" title="Ganze Familie zeigen" onClick={() => fit()}>
              <Users />
            </Button>
          </div>
        )}
      </div>
    </PersonContextMenu>
  )
}

/** Choose the family: all of them, biggest first, searchable by name or by anyone in it. */
function FamilyPicker({ families, current, onPick }: { families: Family[]; current: Family; onPick: (f: Family) => void }) {
  const { doc } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const norm = (x: string) => x.toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '')
  const words = norm(q).split(/\s+/).filter(Boolean)
  const shown = words.length
    ? families.filter((f) => {
        const hay = norm([...f.names, ...f.members.map((m) => displayName(getThing(doc, m)))].join(' '))
        return words.every((w) => hay.includes(w))
      })
    : families
  return (
    <Popover open={open} onOpenChange={(o) => {
        setOpen(o)
        if (!o) setQ('')
      }}>
      <PopoverTrigger render={<Button variant="secondary" className={cn(floatPill, 'max-w-[min(22rem,calc(100vw-2rem))] min-w-0 shrink')} />}>
        <Users />
        <span className="min-w-0 truncate">{current.name}</span>
        <ChevronDown className="size-4! opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)] p-1.5">
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Familie oder Person suchen" className="mb-1 h-9" />
        <div className="max-h-[55vh] overflow-y-auto">
          {shown.map((f) => (
            <button
              key={f.id}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              onClick={() => {
                onPick(f)
                setOpen(false)
                setQ('')
              }}
            >
              <span className="flex w-4 shrink-0 justify-center">{f.id === current.id && <Check className="size-4" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block">{f.names.join(' · ')}</span>
                <span className="block text-xs text-muted-foreground">{f.members.length} Personen</span>
              </span>
            </button>
          ))}
          {!shown.length && <p className="px-2 py-3 text-sm text-muted-foreground">Keine Familie gefunden.</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const DASH = { solid: undefined, dashed: '7 5', dotted: '1.5 4' }

/** All lines (one SVG under the people) and the notes on them. */
function Lines({ layout }: { layout: TreeLayout }) {
  const { select } = useApp()
  const open = (pair?: [string, string]) => pair && select({ kind: 'pair', a: pair[0], b: pair[1] })
  return (
    <>
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={layout.width} height={layout.height}>
        {layout.paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill="none"
            // one opaque colour and width: where lines meet or lie on each other they read as one
            className="stroke-(--tree-line)"
            strokeWidth={2}
            strokeDasharray={DASH[p.style]}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {p.title && <title>{p.title}</title>}
          </path>
        ))}
        {/* wide invisible copies of the lines that open their connection */}
        {layout.paths.map((p, i) =>
          p.pair ? (
            <path key={'hit' + i} d={p.d} fill="none" stroke="transparent" strokeWidth={14} className="pointer-events-auto cursor-pointer hover:stroke-foreground/10" onClick={() => open(p.pair)}>
              <title>{p.title ? `${p.title} – Verbindung anschauen` : 'Verbindung anschauen'}</title>
            </path>
          ) : null,
        )}
      </svg>
      {layout.texts.map((x, i) => (
        <div
          key={i}
          title={x.title}
          className={cn('absolute truncate text-center text-[10px] leading-[13px] text-muted-foreground', x.pair && 'cursor-pointer hover:text-foreground')}
          onClick={() => open(x.pair)}
          style={{ left: x.x - x.width / 2, top: x.y - (x.sub ? 26 : 13), width: x.width }}
        >
          <span className="block truncate">{x.text}</span>
          {x.sub && <span className="block truncate tabular-nums">{x.sub}</span>}
        </div>
      ))}
    </>
  )
}

/** A person: round photo, name, years of life below. */
function Person({ n, selected, onClick }: { n: TreeNode; selected: boolean; onClick: (e: React.MouseEvent) => void }) {
  const { doc, user, select } = useApp()
  /** The unknown parent becomes a new person, already parent of the children; its editor opens. */
  const create = () => {
    const cat = parentCategories(doc)[0]
    if (!cat) return
    let id = ''
    doc.transact(() => {
      id = createThing(doc, user, KIND.person, [])
      for (const c of n.children ?? []) {
        if (cat.type === 'child') addLink(doc, user, c, id, cat.id, 'ab')
        else addLink(doc, user, id, c, cat.id, 'ab')
      }
    })
    select({ kind: 'things', ids: [id] })
  }
  const { R, SLOT } = TREE
  const style = { left: n.x - SLOT / 2, top: n.y - R, width: SLOT }
  if (n.unknown)
    return (
      <button className="group absolute flex flex-col items-center" style={style} title="Gemeinsames Elternteil, nicht bekannt (vielleicht auch mehrere) – antippen, um es anzulegen" onClick={create}>
        <span className="flex transition group-hover:scale-105 group-hover:border-foreground/50 items-center justify-center rounded-full border-2 border-dashed border-foreground/25 bg-background/60 text-xl font-semibold text-muted-foreground" style={{ width: R * 2, height: R * 2 }}>
          ?
        </span>
        <span className="mt-2 max-w-full truncate text-[13px] leading-tight text-muted-foreground">Unbekannt</span>
        <span className="text-[11px] text-muted-foreground/80 group-hover:text-foreground">Elternteil anlegen</span>
      </button>
    )
  const t = getThing(doc, n.id)
  const years = lifeSpan(doc, n.id)
  return (
    <div className={cn('absolute flex flex-col items-center', n.guest && 'opacity-75')} style={style}>
      <button
        data-person={n.id}
        className={cn('rounded-full transition hover:scale-105', selected && 'ring-[3px] ring-[#2563eb] ring-offset-2 ring-offset-background')}
        onClick={onClick}
        title={displayName(t)}
      >
        <ThingAvatar thing={t} size={R * 2} className="shadow-sm" />
      </button>
      <button data-person={n.id} className="mt-1.5 max-w-full truncate px-1 text-[13px] leading-tight font-medium hover:underline" onClick={onClick}>
        {displayName(t)}
      </button>
      {years && <span className="text-[11px] text-muted-foreground tabular-nums">{years}</span>}
    </div>
  )
}

/** On the left, at each row: which generation it is (1 = the newest). */
function Generations({ layout, cam, height, short }: { layout: TreeLayout; cam: Cam; height: number; short: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-y-0 left-0">
      {layout.rows.map((y, r) => {
        const top = cam.y + y * cam.k
        if (top < 40 || top > height - 20) return null
        const gen = layout.generations - r
        return (
          <span key={r} className="absolute left-2 -translate-y-1/2 rounded-full bg-background/80 px-2 py-0.5 text-[11px] whitespace-nowrap text-muted-foreground shadow-xs backdrop-blur" style={{ top }}>
            {short ? `Gen. ${gen}` : gen === 1 ? 'Generation 1 · neueste' : `Generation ${gen}`}
          </span>
        )
      })}
    </div>
  )
}
