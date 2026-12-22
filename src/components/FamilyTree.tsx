import { Eye, LocateFixed, Minus, Plus, TreeDeciduous, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { clampK, usePanZoom, type Cam } from '@/hooks/usePanZoom'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { familiesOf, lifeSpan, TREE, treeLayout, type TreeLayout, type TreeNode } from '@/model/familyTree'
import { addLink, createThing, displayName, getThing } from '@/model/ops'
import { parentCategories } from '@/model/kinship'
import { KIND } from '@/model/schema'
import { throttledSave, useUi, type TreeCam } from '@/state/ui'
import { DrawingPicker } from './DrawingPicker'
import { controlColumn, floatPill, MainViewNav, toolbarRight } from './MainViewSwitch'
import { PersonContextMenu, pointOf } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { treeFocus } from './treeFocus'

/*
 * The family tree (Stammbaum) of one family: generations as rows (newest at the bottom), partners
 * side by side, children below the middle of their parents. Moving: usePanZoom. Layout: src/model/familyTree.ts.
 */

const saveCamera = throttledSave('treeCamera')

export function FamilyTree() {
  const { doc, user, selection, clickThing, compact, openCategories } = useApp()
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
  const familyId = family?.id ?? ''
  const save = useCallback((c: Cam) => saveCamera({ ...c, family: familyId } satisfies TreeCam), [familyId])
  const { ref, size, cam, camRef, animate, setCam, view, centre: focus, zoomAt, cancel, transform, handlers } = usePanZoom(useUi.getState().treeCamera, save)

  /** All of the family if it fits readably; else its top, or you if you're in it. */
  const fit = (animated = true) => {
    if (!layout || !size.w) return
    const v = view()
    const k = clampK(Math.max(compact ? 0.55 : 0.4, Math.min(1, v.w / layout.width, v.h / layout.height)))
    const me = layout.nodes.get(user)
    if ((layout.width * k > v.w || layout.height * k > v.h) && me) return focus(me, animated, k)
    setCam({ k, x: v.left + (v.w - layout.width * k) / 2, y: v.top + Math.max(0, (v.h - layout.height * k) / 2) }, animated)
  }

  // a new family: where it was looked at last, else all of it; a requested person: centred
  const [focusTick, setFocusTick] = useState(0)
  useEffect(() => {
    return treeFocus.on(() => setFocusTick((t) => t + 1))
  }, [])
  const shownFamily = useRef<string | null>(null)
  useEffect(() => {
    if (!layout || !size.w) return
    const pending = treeFocus.peek()
    const want = pending ? layout.nodes.get(pending) : undefined
    if (want) {
      treeFocus.take()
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

  // ------------------------------------------------------------------ what is shown
  const selected = new Set(selection.kind === 'things' ? selection.ids : [])
  const me = layout?.nodes.get(user)

  return (
    <PersonContextMenu
      resolve={(e) => {
        const id = pointOf(e)?.target?.closest<HTMLElement>('[data-person]')?.dataset.person
        return id ? [id] : null
      }}
      onOpen={cancel}
    >
      <div
        ref={ref}
        className="relative h-full w-full touch-none overflow-clip select-none"
        {...handlers}
      >
        {layout ? (
          <>
            <Generations layout={layout} cam={cam} height={size.h} short={compact} />
            <div
              className={cn('absolute top-0 left-0 origin-top-left', animate && 'transition-transform duration-500 ease-out')}
              style={{ transform, width: layout.width, height: layout.height }}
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
          {family && (
            <DrawingPicker
              icon={Users}
              label={family.name}
              current={family.id}
              placeholder="Familie oder Person suchen"
              empty="Keine Familie gefunden."
              items={list.map((f) => ({ id: f.id, title: f.names.join(' · '), sub: `${f.members.length} Personen`, search: () => [...f.names, ...f.members.map((m) => displayName(getThing(doc, m)))].join(' ') }))}
              onPick={(id) => {
                const f = list.find((x) => x.id === id)
                if (f) set({ treeAnchor: f.members.includes(user) ? user : f.members[0] })
              }}
            />
          )}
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
