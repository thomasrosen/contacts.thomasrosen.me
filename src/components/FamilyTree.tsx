import { AddItems } from '@/components/AddItems'
import { tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { Baby, ChevronRight, Heart, LocateFixed, Plus, Tree, UserPlus, Users, ZoomIn, ZoomOut } from '@/components/icons'
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MenuGroup, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { clampK, usePanZoom, type Cam } from '@/hooks/usePanZoom'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { DEFAULT_TREE_OPTIONS, familiesOf, generationName, pathData, TREE, treeLayout, type Point, type TreeLayout, type TreeNode, type TreePath, type TreeOptions, type TreeText } from '@/model/familyTree'
import { displayName, getThing } from '@/model/ops'
import { canAdd, childrenOf, parentsOf, partnersNow, siblingsOf, type Relative } from '@/model/relatives'
import { emphasisOf, isNear, type Emphasis } from '@/model/treeWay'
import { throttledSave, useUi, type TreeCam } from '@/state/ui'
import { DrawingPicker } from './DrawingPicker'
import { SwitchRow } from './calendar/setting-row'
import { areasAsked, filterActive, filteredIds } from '@/model/filter'
import { Controls, toolbarRight } from './MainViewSwitch'
import { OptionGroup, OptionText, ViewOptions } from './ViewOptions'
import { PersonContextMenu, pointOf } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { Choosing } from './Choosing'
import { TreeExportMenu } from './TreeExportMenu'
import { TreeAdd, type Adding } from './TreeAdd'
import { treeFocus } from './treeFocus'
import { placeOf, useTreeMotion } from './useTreeMotion'

/*
 * The family tree (Stammbaum) of one family: generations as rows (newest at the bottom), partners
 * side by side, children below the middle of their parents. Moving: usePanZoom. Layout: src/model/familyTree.ts.
 * A change moves people to their new place (useTreeMotion). Relatives are
 * added from the menu of a person (TreeAdd).
 */

const saveCamera = throttledSave('treeCamera')

/** The open connection: bright pink, whatever its kind. */
const PINK = '#ff2d55'
/** Chosen people, and the way between them. */
const BLUE = '#2563eb'

type Shift = { x: number; y: number }
function shifted(l: TreeLayout, { x, y }: Shift): TreeLayout {
  if (!x && !y) return l
  const at = <T extends Shift>(p: T): T => ({ ...p, x: p.x + x, y: p.y + y })
  return {
    ...l,
    nodes: new Map([...l.nodes].map(([id, n]) => [id, at(n)])),
    paths: l.paths.map((p) => ({ ...p, pts: p.pts?.map(([px, py, round]): Point => [px + x, py + y, round]), hops: p.hops?.map((h) => (h.level ? { ...h, at: h.at + y, from: h.from + x, to: h.to + x } : { ...h, at: h.at + x, from: h.from + y, to: h.to + y })), arc: p.arc && [p.arc[0] + x, p.arc[1] + y, p.arc[2] + y, p.arc[3] + x, p.arc[4] + y] })),
    texts: l.texts.map(at),
    rows: l.rows.map((r) => ({ ...r, y: r.y + y })),
  }
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0

/** Who and what was in the drawing before and isn't any more: fades away. */
type Gone = { nodes: TreeNode[]; paths: TreePath[]; texts: TreeText[] }
const GONE_FOR = 300

/** A tree as it is drawn: `fresh` moved by `shift`. */
type Placed = { fresh: TreeLayout; layout: TreeLayout; shift: Shift; gone?: Gone }
const NO_SHIFT: Shift = { x: 0, y: 0 }
/** Put a new layout where most people stay where they were in the one before. */
function placeLike(fresh: TreeLayout, before?: TreeLayout): Placed {
  const stay = [...fresh.nodes.values()].flatMap((n) => {
    const was = before?.nodes.get(n.id)
    return was ? [{ x: was.x - n.x, y: was.y - n.y }] : []
  })
  const shift = { x: median(stay.map((s) => s.x)), y: median(stay.map((s) => s.y)) }
  if (!before || !stay.length) return { fresh, layout: shifted(fresh, shift), shift }
  const without = <T extends { id: string }>(was: Iterable<T>, now: Iterable<T>) => {
    const ids = new Set([...now].map((x) => x.id))
    return [...was].filter((x) => !ids.has(x.id))
  }
  const gone = { nodes: without(before.nodes.values(), fresh.nodes.values()), paths: without(before.paths, fresh.paths), texts: without(before.texts, fresh.texts) }
  return { fresh, layout: shifted(fresh, shift), shift, gone: gone.nodes.length || gone.paths.length || gone.texts.length ? gone : undefined }
}

export function FamilyTree() {
  const { doc, user, compact, openCategories, openGenerations, selection, picked, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 })
  const anchor = useUi((u) => u.treeAnchor)
  const opts = useUi((u) => u.treeOptions)
  const set = useUi((u) => u.set)
  const all = familiesOf(doc)
  // the filter leaves the families somebody of is in it
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const only = useMemo(() => (filterActive(filter) ? new Set(filteredIds(doc, filter, { map: true })) : null), [doc, filter, version])
  const list = only ? all.list.filter((f) => f.members.some((id) => only.has(id))) : all.list
  const familyWith = (id: string) => list.find((f) => f === all.byPerson.get(id))
  const family = familyWith(anchor) ?? familyWith(user) ?? list[0]
  const asked = filter.tokens.findLast((t) => t.k === 'thing' && all.byPerson.has(t.id))?.id
  useEffect(() => {
    if (!asked) return
    treeFocus.request(asked)
    set({ treeAnchor: asked })
  }, [asked, set])
  const can = canAdd(doc)
  const fresh = family ? treeLayout(doc, family, opts) : null

  // after a change most people stay exactly where they are on the screen: the new drawing is
  // shifted by how far most of them moved in it (`shift` belongs to this visit only)
  const [placed, setPlaced] = useState<Placed | null>(null)
  let current = placed
  if (fresh !== (placed?.fresh ?? null)) {
    current = fresh && placeLike(fresh, placed?.layout)
    setPlaced(current)
  }
  const layout = current?.layout ?? null
  const gone = current?.gone
  useEffect(() => {
    if (!gone) return
    const timer = setTimeout(() => setPlaced((p) => (p?.gone === gone ? { ...p, gone: undefined } : p)), GONE_FOR)
    return () => clearTimeout(timer)
  }, [gone])
  const shift = current?.shift ?? NO_SHIFT
  const shiftRef = useRef(shift)
  useLayoutEffect(() => {
    shiftRef.current = shift
  }, [shift])

  // always from the store's latest state, so two quick toggles don't undo each other
  const setOpt = (k: keyof TreeOptions, v: boolean) => set({ treeOptions: { ...useUi.getState().treeOptions, [k]: v } })
  const shows = (k: keyof TreeOptions) => opts[k] !== false
  const option = (k: keyof TreeOptions, title: string, sub: string) => <SwitchRow label={<OptionText title={title} hint={sub} />} checked={shows(k)} onChange={(v) => setOpt(k, v)} />
  const familyId = family?.id ?? ''
  const save = useCallback((c: Cam) => {
    const { x, y } = shiftRef.current
    saveCamera({ k: c.k, x: c.x + x * c.k, y: c.y + y * c.k, family: familyId } satisfies TreeCam)
  }, [familyId])
  const { ref, markRef, size, cam, camRef, animate, setCam, view, centre: focus, zoomAt, cancel, transform, handlers } = usePanZoom(useUi.getState().treeCamera, save)

  /** All of the family, however small; `readable`: only if one can read it then, else its top, or you if you're in it. */
  const fit = (animated = true, readable = false) => {
    if (!layout || !size.w) return
    const all = view()
    // next to the numbers of the generations
    const pad = compact ? 84 : 200
    // phone: the buttons on the right are above the middle, where a wide tree ends up
    const v = { ...all, left: all.left + pad, w: all.w - pad + (compact ? 60 : 0) }
    const k = clampK(Math.max(!readable ? 0 : compact ? 0.55 : 0.4, Math.min(1, v.w / layout.width, v.h / layout.height)))
    const me = layout.nodes.get(user)
    if (readable && (layout.width * k > v.w || layout.height * k > v.h) && me) return focus(me, animated, k)
    const { x, y } = shift
    setCam({ k, x: v.left + (v.w - layout.width * k) / 2 - x * k, y: v.top + Math.max(0, (v.h - layout.height * k) / 2) - y * k }, animated)
  }

  // a new family: where it was looked at last, else all of it; a requested person: centred
  const [focusTick, setFocusTick] = useState(0)
  useEffect(() => {
    return treeFocus.on(() => setFocusTick((t) => t + 1))
  }, [])
  const shownFamily = useRef<string | null>(null)
  const shownPeople = useRef<TreeLayout['nodes'] | null>(null)
  useEffect(() => {
    if (!layout || !size.w) return
    // the same family with someone more or less (its id may be another then): nothing jumps
    const people = shownPeople.current
    shownPeople.current = layout.nodes
    if (shownFamily.current !== null && people && [...people.keys()].some((id) => layout.nodes.has(id))) {
      shownFamily.current = familyId
      save(camRef.current)
    }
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
    fit(!first, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [familyId, layout, size.w > 0, focusTick])

  const world = useRef<HTMLDivElement>(null)
  // who is open or chosen: their closest relatives, or the way between them, stand out
  const chosenKey = [...new Set([...(selection.kind === 'things' ? selection.ids : []), ...picked])].join('|')
  const fade = opts.fade !== false
  const emphasis = useMemo(() => {
    const e = layout && chosenKey ? emphasisOf(layout, chosenKey.split('|')) : null
    // nobody steps back, only the way between them stays
    return e && !fade ? { ...e, people: new Set(layout!.nodes.keys()) } : e
  }, [layout, chosenKey, fade])
  useTreeMotion(world, layout, emphasis?.ways)

  // ------------------------------------------------------------------ adding relatives
  const [adding, setAdding] = useState<Adding | null>(null)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const addAt = useCallback((r: Relative, x: number, y: number) => setAdding({ r, x, y }), [])
  const closeAdd = useCallback(() => setAdding(null), [])
  // someone just added who ended up off the screen (or below the editor): go there
  const [added, setAdded] = useState<string | null>(null)
  const addedNode = added ? layout?.nodes.get(added) : undefined
  useEffect(() => {
    if (!addedNode) return
    setAdded(null)
    const v = view(), c = camRef.current
    const sx = c.x + addedNode.x * c.k, sy = c.y + addedNode.y * c.k
    if (sx < v.left + 40 || sx > v.left + v.w - 40 || sy < v.top + 40 || sy > v.top + v.h - 60) focus(addedNode, true, c.k)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addedNode])
  /** More entries in the menu of a person (right click, long press). */
  const addItems = (id: string) => {
    const n = layout?.nodes.get(id)
    if (!n) return null
    const parents = parentsOf(doc, id)
    const siblings = siblingsOf(doc, id).length
    // after the menu has closed, so that it doesn't take the focus back
    const item = (Icon: typeof Plus, label: string, count: number, r: Relative) => (
      <MenuItem onClick={() => setTimeout(() => addAt(r, n.x, n.y + TREE.R), 0)}>
        <Icon /> <span className="whitespace-nowrap">{label}</span>
        {count > 0 && (
          <Badge variant="secondary" className="ml-auto min-w-5 bg-foreground/10 px-1.5 tabular-nums" aria-label={tr('familyTree.n-entered', { n: count })}>
            {count}
          </Badge>
        )}
      </MenuItem>
    )
    return (
      <>
        <MenuSeparator />
        <MenuGroup>
          {can.parent && item(UserPlus, tr('familyTree.parent-add'), parents.length, { kind: 'parent', children: [id] })}
          {parents.length ? can.parent && item(Users, tr('familyTree.sibling-add'), siblings, { kind: 'child', parents }) : can.sibling && item(Users, tr('familyTree.sibling-add'), siblings, { kind: 'sibling', of: id })}
          {can.partner && item(Heart, tr('familyTree.partner-add'), partnersNow(doc, id).length, { kind: 'partner', of: id })}
          {can.parent && item(Baby, tr('common.child-add'), childrenOf(doc, id).length, { kind: 'child', parents: [id] })}
        </MenuGroup>
      </>
    )
  }

  // ------------------------------------------------------------------ what is shown
  const me = layout?.nodes.get(user)

  return (
    <PersonContextMenu
      resolve={(e) => {
        const el = pointOf(e)?.target, id = el?.closest<HTMLElement>('[data-person]')?.dataset.person
        if (id) return [id]
        // the background: something new, in the areas that are asked for
        return el && !el.closest('[data-tree-ui],button,a,input') ? { ids: [], top: <AddItems into={areasAsked(doc, filter)} /> } : null
      }}
      onOpen={cancel}
      extra={addItems}
    >
      <div
        ref={ref}
        data-picks-own
        className="relative h-full w-full touch-none overflow-clip select-none"
        {...handlers}
      >
        <Choosing ref={markRef} />
        {layout ? (
          <>
            <div
              className={cn('absolute top-0 left-0 origin-top-left', animate && 'transition-transform duration-500 ease-out')}
              ref={world}
              // lines stay visible when everything is far away
              style={{ transform, width: layout.width, height: layout.height, '--line': `${Math.max(2, 1 / cam.k)}px` } as React.CSSProperties}
            >
              <World layout={layout} version={version} chosen={chosenKey} emphasis={emphasis} gone={gone} onAdd={addAt} />
              <span ref={anchorRef} className="pointer-events-none absolute size-0" style={{ left: adding?.x ?? 0, top: adding?.y ?? 0 }} />
            </div>
            <Generations layout={layout} cam={cam} height={size.h} short={compact} />
            <TreeAdd adding={adding} anchor={anchorRef} onClose={closeAdd} onAdded={setAdded} />
          </>
        ) : (
          <Empty fill icon={Tree} title={only ? tr('common.no-results') : tr('familyTree.empty')} text={only ? undefined : tr('familyTree.empty-hint')}>
            <Button variant="secondary" className={cn(only && 'hidden')} onClick={() => openCategories('link')} data-tree-ui>
              {tr('common.categories-manage')}
            </Button>
          </Empty>
        )}

        <div data-tree-ui className={cn('pointer-events-none absolute top-3 left-(--row-l,var(--edge-l)) z-10 flex gap-2 [&>*]:pointer-events-auto', compact ? 'flex-nowrap' : 'flex-wrap', toolbarRight)} style={{ top: 'var(--toolbar-top)' }}>
          {family && (
            <DrawingPicker
              icon={Users}
              label={family.name}
              current={family.id}
              placeholder={tr('familyTree.search')}
              empty={tr('familyTree.none-found')}
              items={list.map((f) => ({ id: f.id, title: f.names.join(' · '), sub: tr('common.n-persons', { n: f.members.length }), search: () => [...f.names, ...f.members.map((m) => displayName(getThing(doc, m)))].join(' ') }))}
              onPick={(id) => {
                const f = list.find((x) => x.id === id)
                if (f) set({ treeAnchor: f.members.includes(user) ? user : f.members[0] })
              }}
            />
          )}
          {layout && <TreeExportMenu layout={layout} />}
        </div>
        <Controls
          options={
            <ViewOptions help="family" beside changed={TREE_OPTIONS.map((k) => shows(k) !== (DEFAULT_TREE_OPTIONS[k] !== false))} onReset={() => set({ treeOptions: DEFAULT_TREE_OPTIONS })}>
              {(close) => (
                <>
                  <OptionGroup title={tr('viewOptions.show')}>
                    {option('step', tr('familyTree.step-parents'), tr('familyTree.step-parents-hint'))}
                    {option('past', tr('familyTree.past-couples'), tr('familyTree.past-couples-hint'))}
                    {option('dates', tr('familyTree.dates'), tr('familyTree.dates-hint'))}
                    {option('fade', tr('familyTree.highlight-close'), tr('familyTree.highlight-close-hint'))}
                  </OptionGroup>
                  <OptionGroup>
                    <button className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm" onClick={() => (close(), openGenerations())}>
                      <span className="flex-1">{tr('familyTree.generations')}</span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </button>
                  </OptionGroup>
                </>
              )}
            </ViewOptions>
          }
        >
          {layout && (
            <>
              <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-in')} onClick={() => zoomAt(1.25, undefined, undefined, true)}>
                <ZoomIn />
              </Button>
              <Button variant="ghost" size="icon" className="rounded-none" title={tr('common.zoom-out')} onClick={() => zoomAt(0.8, undefined, undefined, true)}>
                <ZoomOut />
              </Button>
              <Button variant="ghost" size="icon" className={cn('rounded-none', !me && 'opacity-40')} disabled={!me} title={me ? tr('common.find-me') : tr('familyTree.not-in-family')} onClick={() => me && focus(me)}>
                <LocateFixed />
              </Button>
              <Button variant="ghost" size="icon" className="rounded-none" title={tr('familyTree.show-whole')} onClick={() => fit()}>
                <Users />
              </Button>
            </>
          )}
        </Controls>
      </div>
    </PersonContextMenu>
  )
}

const TREE_OPTIONS = ['step', 'past', 'dates', 'fade'] as const satisfies (keyof TreeOptions)[]

/** Who isn't closely related to the chosen person steps back a little. */
const fading = 'transition-opacity duration-300'
const FAR = 'opacity-(--tree-far)'

const DASH = { solid: undefined, dashed: '7 5', dotted: '1.5 4' }

type WorldProps = {
  layout: TreeLayout
  /** changes with the document: names, photos, dates */
  version: number
  /** ids of the open and the chosen people, and what stands out because of them */
  chosen: string
  emphasis: Emphasis | null
  gone?: Gone
  onAdd: (r: Relative, x: number, y: number) => void
}

/** Everything that moves with the camera; not drawn anew while it is moved. */
const World = memo(function World({ layout, chosen, emphasis, gone, onAdd }: WorldProps) {
  const { selection, clickThing } = useApp()
  const selected = new Set(chosen.split('|'))
  const near = emphasis?.people
  const pair = selection.kind === 'pair' ? [selection.a, selection.b] : []
  return (
    <>
      <Lines layout={layout} pair={pair} emphasis={emphasis} />
      {gone && (
        <div className="pointer-events-none animate-out fade-out-0 fill-mode-forwards" style={{ animationDuration: `${GONE_FOR}ms` }} aria-hidden>
          <svg className="absolute top-0 left-0 overflow-visible" width={layout.width} height={layout.height}>
            {gone.paths.map((p) => (
              <path key={p.id} d={pathData(p)} className={cn('stroke-(--tree-line)', p.blob ? 'fill-(--tree-line)' : 'fill-none')} style={{ strokeWidth: 'var(--line)' }} strokeDasharray={DASH[p.style]} strokeLinecap="round" />
            ))}
          </svg>
          {gone.texts.map((x) => (
            <Note key={x.id} x={x} />
          ))}
          {gone.nodes.map((n) => (
            <Person key={n.id} n={n} dim={false} />
          ))}
        </div>
      )}
      {[...layout.nodes.values()].map((n) => (
        <Person key={n.id} n={n} dim={!!near && !near.has(n.id)} ring={selected.has(n.id) ? BLUE : pair.includes(n.id) ? PINK : undefined} onClick={(e) => clickThing(n.id, e.metaKey || e.ctrlKey)} onAdd={onAdd} />
      ))}
    </>
  )
})

/** The lines of a selected connection; brothers and sisters: both lines from their parents. */
function linesOfPair(paths: TreePath[], [a, b]: string[]): TreePath[] {
  if (!b) return []
  const direct = paths.filter((p) => p.pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a)))
  if (direct.length) return direct
  const own = [a, b].map((id) => paths.find((p) => p.id === `child:${id}`))
  const [x, y] = own
  return x?.pts && y?.pts && x.pts[0].join() === y.pts[0].join() ? [x, y] : []
}

/** All lines (one SVG under the people) and the notes on them. */
function Lines({ layout, pair, emphasis }: { layout: TreeLayout; pair: string[]; emphasis: Emphasis | null }) {
  const { select } = useApp()
  const open = (p?: [string, string]) => p && select({ kind: 'pair', a: p[0], b: p[1] })
  const near = (p: TreePath) => !emphasis || isNear(p, emphasis.people)
  const line = (p: TreePath, color?: string) => (
    <path
      key={(color ?? '') + p.id}
      data-line={p.id}
      d={pathData(p)}
      fill={p.blob ? color : 'none'}
      // one opaque colour and width: where lines meet or lie on each other they read as one
      className={color ? undefined : cn('transition-[stroke,fill] duration-300', near(p) ? 'stroke-(--tree-line)' : 'stroke-(--tree-line-far)', p.blob && (near(p) ? 'fill-(--tree-line)' : 'fill-(--tree-line-far)'))}
      stroke={color}
      style={{ strokeWidth: color ? 'calc(var(--line) * 2)' : 'var(--line)' }}
      strokeDasharray={DASH[p.style]}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {p.title && <title>{p.title}</title>}
    </path>
  )
  return (
    <>
      <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={layout.width} height={layout.height}>
        {/* those that stand out over the others where they share a piece */}
        {layout.paths.map((p) => line(p))}
        {emphasis && layout.paths.filter(near).map((p) => <Fragment key={'near' + p.id}>{line(p)}</Fragment>)}
        {emphasis?.ways.map((p) => line(p, BLUE))}
        {linesOfPair(layout.paths, pair).map((p) => line(p, PINK))}
        {/* wide invisible copies of the lines that open their connection */}
        {layout.paths.map((p) =>
          p.pairs.length ? (
            <path key={'hit' + p.id} data-line={p.id} d={pathData(p)} fill="none" stroke="transparent" strokeWidth={14} className="pointer-events-auto cursor-pointer hover:stroke-foreground/10" onClick={() => open(p.pairs[0])}>
              <title>{p.title ? tr('familyTree.view-connection', { title: p.title }) : tr('common.connection-view')}</title>
            </path>
          ) : null,
        )}
      </svg>
      {layout.texts.map((x) => (
        <Note key={x.id} x={x} dim={!!emphasis && !(x.pair?.every((id) => emphasis.people.has(id)) ?? false)} onClick={x.pair && (() => open(x.pair))} />
      ))}
    </>
  )
}

/** What kind of couple two are, on the line between them. */
function Note({ x, dim, onClick }: { x: TreeText; dim?: boolean; onClick?: () => void }) {
  return (
    <div data-move={`text:${x.id}`} className={cn('absolute top-0 left-0', fading, dim && FAR)} style={{ transform: placeOf(x.x, x.y) }}>
      <div title={x.title} className={cn('absolute bottom-0 -translate-x-1/2 text-center text-3xs leading-[13px] text-muted-foreground', onClick && 'cursor-pointer hover:text-foreground')} onClick={onClick} style={{ width: x.width }}>
        <span className="block truncate">{x.text}</span>
        {x.sub && <span className="block truncate tabular-nums">{x.sub}</span>}
      </div>
    </div>
  )
}

/** A person: round photo, name, years of life below. */
function Person({ n, ring, dim, onClick, onAdd }: { n: TreeNode; ring?: string; dim: boolean; onClick?: (e: React.MouseEvent) => void; onAdd?: WorldProps['onAdd'] }) {
  const { doc } = useApp()
  const { R, SLOT } = TREE
  const box = { left: -SLOT / 2, top: -R, width: SLOT }
  const outer = { 'data-move': `person:${n.id}`, className: cn('absolute top-0 left-0', fading, dim && FAR), style: { transform: placeOf(n.x, n.y) } }
  if (n.unknown)
    return (
      <div {...outer}>
        <button className="group absolute flex flex-col items-center" style={box} title={tr('familyTree.parent-add')} onClick={() => onAdd?.({ kind: 'parent', children: n.children ?? [] }, n.x, n.y + R)}>
          <span className="flex transition group-hover:scale-105 group-hover:border-foreground/50 items-center justify-center rounded-full border-2 border-dashed border-foreground/25 bg-background/60 text-xl font-semibold text-muted-foreground" style={{ width: R * 2, height: R * 2 }}>
            ?
          </span>
          <span className="mt-2 max-w-full truncate text-sm leading-tight text-muted-foreground">{tr('common.unknown')}</span>
        </button>
      </div>
    )
  const t = getThing(doc, n.id)
  return (
    <div {...outer}>
      {/* the room beside the photo is left to the lines there */}
      <div data-lift className={cn('pointer-events-none absolute flex flex-col items-center [&>button]:pointer-events-auto', n.guest && 'opacity-75')} style={box}>
        <button
          data-person={n.id}
          className={cn('rounded-full transition hover:scale-105', ring && 'ring-[3px] ring-(--ring-color) ring-offset-2 ring-offset-background')}
          style={{ '--ring-color': ring } as React.CSSProperties}
          onClick={onClick}
          title={displayName(t)}
        >
          <ThingAvatar thing={t} size={R * 2} className="shadow-sm" mark={false} />
        </button>
        <button data-person={n.id} className="mt-2 text-sm leading-4 font-medium hover:underline" onClick={onClick}>
          {n.name.map((line, i) => (
            <span key={i} className="block whitespace-nowrap">
              {line}
            </span>
          ))}
        </button>
        {n.years && <span className="text-2xs leading-4 text-muted-foreground tabular-nums">{n.years}</span>}
      </div>
    </div>
  )
}

/** On the left, at each row: which generation it is (0 = the newest, the one before it -1), when they were born and what people born then are called. */
function Generations({ layout, cam, height, short }: { layout: TreeLayout; cam: Cam; height: number; short: boolean }) {
  const { rows } = layout
  // rows close together: one line each
  const room = Math.min(...rows.slice(1).map((r, i) => r.y - rows[i].y)) * cam.k
  // even closer: only every second or third
  const every = Math.max(1, Math.ceil(24 / room))
  return (
    <div className="pointer-events-none absolute inset-y-0 left-0">
      {rows.map(({ y, gen, years, names }, r) => {
        const top = cam.y + y * cam.k
        if (gen % every || top < 40 || top > height - 20) return null
        const plain = `${short ? tr('familyTree.gen-short') : tr('common.generation')} ${generationName(gen)}`
        const name = !gen && !short ? tr('common.newest-generation', { generation: plain }) : plain
        const born = years && (years[0] === years[1] ? String(years[0]) : `${years[0]}–${years[1]}`)
        return (
          <div key={r} className="absolute left-2 -translate-y-1/2 rounded-xl bg-background/80 px-2 py-1 text-2xs leading-[15px] whitespace-nowrap text-muted-foreground shadow-xs backdrop-blur" style={{ top }}>
            <span className="font-medium text-foreground/80">{name}</span>
            {born && (room < 60 ? <span className="tabular-nums"> · {born}</span> : <span className="block tabular-nums">{born}</span>)}
            {room >= 60 && (short ? names.map((n) => <span key={n} className="block text-3xs leading-[13px]">{n}</span>) : names.length > 0 && <span className="block">{names.join(', ')}</span>)}
          </div>
        )
      })}
    </div>
  )
}
