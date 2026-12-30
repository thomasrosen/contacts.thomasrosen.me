import { AddItems } from '@/components/AddItems'
import { tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { Building, LocateFixed, Maximize, ZoomIn, ZoomOut } from '@/components/icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { clampK, usePanZoom, type Cam } from '@/hooks/usePanZoom'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { displayName, getThing } from '@/model/ops'
import { CARD, DEFAULT_ORG_CHART_OPTIONS, orgChartLayout, orgCharts, type OrgCard, type OrgChartOptions, type OrgPath } from '@/model/orgChart'
import { throttledSave, useUi } from '@/state/ui'
import { DrawingPicker } from './DrawingPicker'
import { SwitchRow } from './calendar/setting-row'
import { areasAsked, filterActive, filteredIds } from '@/model/filter'
import { Controls, toolbarRight } from './MainViewSwitch'
import { OptionGroup, OptionText, ViewOptions } from './ViewOptions'
import { Choosing } from './Choosing'
import { PersonContextMenu, pointOf } from './PersonActions'
import { ThingAvatar } from './ThingAvatar'
import { orgFocus } from './treeFocus'

/*
 * The chart (Organigramm) of one organisation with everything below it, from top to bottom; in
 * each the people with their roles, who leads it in a section of their own on top. Layout: src/model/orgChart.ts, moving: usePanZoom.
 */

const saveCamera = throttledSave('orgCamera')


export function OrgChart() {
  const { doc, user, selection, picked, clickThing, compact, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 })
  const anchor = useUi((u) => u.orgAnchor)
  const opts = useUi((u) => u.orgOptions)
  const set = useUi((u) => u.set)
  const charts = orgCharts(doc, opts.former)
  // the filter leaves the charts with somebody or something of it
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const only = useMemo(() => (filterActive(filter) ? new Set(filteredIds(doc, filter, { map: true })) : null), [doc, filter, version])
  const list = only ? charts.list.filter((c) => [...c.orgs, ...c.people].some((id) => only.has(id))) : charts.list
  const asked = filter.tokens.findLast((t) => t.k === 'thing' && charts.byOrg.has(t.id))?.id
  useEffect(() => {
    if (!asked) return
    orgFocus.request(asked)
    set({ orgAnchor: asked })
  }, [asked, set])
  const chart = list.find((c) => c === charts.byOrg.get(anchor)) ?? list.find((c) => c.people.includes(user)) ?? list[0]
  /** organisations whose people are all shown */
  const [openPeople, setOpenPeople] = useState<Set<string>>(new Set())
  const layout = useMemo(() => (chart ? orgChartLayout(chart, opts, openPeople) : null), [chart, opts, openPeople])
  const toggle = (k: keyof OrgChartOptions, v = !useUi.getState().orgOptions[k]) => set({ orgOptions: { ...useUi.getState().orgOptions, [k]: v } })

  const chartId = chart?.id ?? ''
  const save = useCallback((c: Cam) => saveCamera({ ...c, chart: chartId }), [chartId])
  const { ref, markRef, size, animate, setCam, view, centre, showRect, zoomAt, cancel, transform, handlers } = usePanZoom(useUi.getState().orgCamera, save)

  /** All of it; `readable`: not smaller than can be read, then from the top. */
  const fit = (animated = true, readable = false) => {
    if (!layout || !chart || !size.w) return
    const v = view()
    const k = clampK(Math.max(readable ? (compact ? 0.6 : 0.5) : 0, Math.min(1, v.w / layout.width, v.h / layout.height)))
    const root = layout.cards.get(chart.id)!
    const wide = layout.width * k > v.w
    setCam({ k, x: wide ? v.left + v.w / 2 - (root.x + CARD.W / 2) * k : v.left + (v.w - layout.width * k) / 2, y: v.top + Math.max(8, (v.h - layout.height * k) / 2) }, animated)
  }
  const focus = (c: OrgCard, animated = true) => centre({ x: c.x + CARD.W / 2, y: c.y + c.h / 2 }, animated)

  // a new chart: where it was looked at last, else all of it; a requested organisation: centred
  const [focusTick, setFocusTick] = useState(0)
  useEffect(() => orgFocus.on(() => setFocusTick((t) => t + 1)), [])
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!layout || !size.w) return
    const pending = orgFocus.peek()
    const want = pending ? layout.cards.get(pending) : undefined
    if (want) {
      orgFocus.take()
      const same = shown.current === chartId
      shown.current = chartId
      focus(want, same)
      return
    }
    if (shown.current === chartId) return
    const first = shown.current === null
    shown.current = chartId
    const saved = useUi.getState().orgCamera
    if (first && saved?.chart === chartId) return setCam(saved)
    fit(!first, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartId, layout, size.w > 0, focusTick])

  const selected = new Set([...(selection.kind === 'things' ? selection.ids : []), ...picked])
  // every place where you are: your row, or the whole card where it isn't shown
  const mine = (layout ? [...layout.cards.values()] : []).flatMap((c) => {
    if (!c.node.people.some((p) => p.id === user)) return []
    const row = c.rows.find((x) => x.person.id === user)
    return [row ? { card: c, x: c.x + 5, y: c.y + row.y + 1, w: CARD.W - 10, h: row.h - 2 } : { card: c, x: c.x, y: c.y, w: CARD.W, h: c.h }]
  })
  /** the frames that light up once after "Mich finden"; `width` makes up for the zoom */
  const [flash, setFlash] = useState<{ tick: number; width: number } | null>(null)
  const findMe = () => {
    if (!mine.length) return
    const pad = 24
    const x = Math.min(...mine.map((m) => m.card.x)) - pad, y = Math.min(...mine.map((m) => m.card.y)) - pad
    const k = showRect({ x, y, w: Math.max(...mine.map((m) => m.card.x + CARD.W)) + pad - x, h: Math.max(...mine.map((m) => m.card.y + m.card.h)) + pad - y })
    setFlash((f) => ({ tick: (f?.tick ?? 0) + 1, width: Math.min(16, 4 / k) }))
  }

  return (
    <PersonContextMenu
      resolve={(e) => {
        const el = pointOf(e)?.target, id = el?.closest<HTMLElement>('[data-person]')?.dataset.person
        if (id) return [id]
        // the background: something new, in the areas that are asked for
        return el && !el.closest('[data-tree-ui],button,a,input') ? { ids: [], top: <AddItems into={areasAsked(doc, filter)} /> } : null
      }}
      onOpen={cancel}
    >
      <div ref={ref} data-picks-own className="relative h-full w-full touch-none overflow-clip select-none" {...handlers}>
        <Choosing ref={markRef} />
        {layout ? (
          <div className={cn('absolute top-0 left-0 origin-top-left', animate && 'transition-transform duration-500 ease-out')} style={{ transform, width: layout.width, height: layout.height }}>
            <Lines paths={layout.paths} width={layout.width} height={layout.height} />
            {[...layout.cards.values()].map((c) => (
              <Card
                key={c.node.id}
                card={c}
                selected={selected}
                onOpen={(id, e) => clickThing(id, e.metaKey || e.ctrlKey)}
                onMore={() =>
                  setOpenPeople((s) => {
                    const next = new Set(s)
                    if (!next.delete(c.node.id)) next.add(c.node.id)
                    return next
                  })
                }
              />
            ))}
            {flash &&
              mine.map((m) => (
                <span
                  key={`${flash.tick}-${m.card.node.id}`}
                  className="find-flash pointer-events-none absolute rounded-2xl"
                  style={{ left: m.x, top: m.y, width: m.w, height: m.h, '--find-width': `${flash.width}px` } as React.CSSProperties}
                  onAnimationEnd={() => setFlash(null)}
                />
              ))}
          </div>
        ) : (
          <Empty fill icon={Building} title={only ? tr('common.no-results') : tr('orgChart.empty')} text={only ? undefined : tr('orgChart.empty-hint')} />
        )}

        <div data-tree-ui className={cn('pointer-events-none absolute left-(--row-l,var(--edge-l)) z-10 flex gap-2 [&>*]:pointer-events-auto', compact ? 'flex-nowrap' : 'flex-wrap', toolbarRight)} style={{ top: 'var(--toolbar-top)' }}>
          {chart && (
            <DrawingPicker
              icon={Building}
              label={chart.root.name}
              current={chart.id}
              placeholder={tr('orgChart.search')}
              empty={tr('orgChart.none-found')}
              items={list.map((c) => ({
                id: c.id,
                title: c.root.name,
                sub: `${tr('common.n-orgs-count', { n: c.orgs.length })} · ${tr('common.n-persons-count', { n: c.people.length })}`,
                search: () => [...c.orgs, ...c.people].map((id) => displayName(getThing(doc, id))).join(' '),
              }))}
              onPick={(id) => set({ orgAnchor: id })}
            />
          )}
        </div>
        <Controls
          options={
            <ViewOptions help="org-charts" beside changed={(['people', 'former', 'loose'] as const).map((k) => (opts[k] !== false) !== (DEFAULT_ORG_CHART_OPTIONS[k] !== false))} onReset={() => set({ orgOptions: DEFAULT_ORG_CHART_OPTIONS })}>
              <OptionGroup title={tr('viewOptions.show')}>
                <SwitchRow label={tr('common.persons')} checked={opts.people} onChange={(v) => toggle('people', v)} />
                <SwitchRow label={<OptionText title={tr('orgChart.former')} hint={tr('orgChart.former-hint')} />} checked={opts.former} onChange={(v) => toggle('former', v)} />
                <SwitchRow label={<OptionText title={tr('orgChart.loose')} hint={tr('orgChart.loose-hint')} />} checked={opts.loose !== false} onChange={(v) => toggle('loose', v)} />
              </OptionGroup>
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
              <Button variant="ghost" size="icon" className={cn('rounded-none', !mine.length && 'opacity-40')} disabled={!mine.length} title={mine.length ? tr('common.find-me') : tr('orgChart.not-in-org')} onClick={findMe}>
                <LocateFixed />
              </Button>
              <Button variant="ghost" size="icon" className="rounded-none" title={tr('orgChart.show-everything')} onClick={() => fit()}>
                <Maximize />
              </Button>
            </>
          )}
        </Controls>
      </div>
    </PersonContextMenu>
  )
}

function Lines({ paths, width, height }: { paths: OrgPath[]; width: number; height: number }) {
  const { select } = useApp()
  return (
    <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={width} height={height}>
      {paths.map((p, i) => (
        <path key={i} d={p.d} fill="none" className={p.loose ? 'stroke-(--chart-loose)' : 'stroke-(--chart-line)'} strokeWidth={2} strokeDasharray={p.dashed ? '6 6' : undefined} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {/* wide invisible copies that open the connection */}
      {paths.map((p, i) =>
        p.pair ? (
          <path key={'hit' + i} data-line d={p.d} fill="none" stroke="transparent" strokeWidth={14} className="pointer-events-auto cursor-pointer hover:stroke-foreground/10" onClick={() => select({ kind: 'pair', a: p.pair![0], b: p.pair![1] })}>
            <title>{p.title ? tr('orgChart.view-connection', { title: p.title }) : tr('common.connection-view')}</title>
          </path>
        ) : null,
      )}
    </svg>
  )
}

/** One organisation: logo, name, what it is; below its people. */
function Card({ card: c, selected, onOpen, onMore }: { card: OrgCard; selected: Set<string>; onOpen: (id: string, e: React.MouseEvent) => void; onMore: () => void }) {
  const { doc } = useApp()
  const n = c.node
  const t = getThing(doc, n.id)
  return (
    <div
      className={cn('absolute overflow-hidden rounded-2xl bg-background shadow-sm ring-1 ring-black/10 dark:ring-white/15', n.former && 'opacity-60 outline-1 outline-foreground/30 outline-dashed', selected.has(n.id) && 'ring-[3px] ring-[#2563eb] dark:ring-[#2563eb]')}
      style={{ left: c.x, top: c.y, width: CARD.W, height: c.h }}
    >
      <button data-person={n.id} className="flex w-full items-center gap-2.5 px-3 text-left hover:bg-muted/60" style={{ height: c.head }} onClick={(e) => onOpen(n.id, e)} title={n.name}>
        <ThingAvatar thing={t} size={34} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-3 text-sm leading-[18px] font-semibold break-words">{n.name}</span>
          <span className="block truncate text-2xs leading-[14px] text-muted-foreground" title={n.text}>
            {n.text}
          </span>
          {n.also.length > 0 && (
            <span className="block truncate text-2xs leading-[14px] text-muted-foreground" title={n.also.join(', ')}>
              {tr('orgChart.also-at', { also: n.also.join(', ') })}
            </span>
          )}
        </span>
      </button>
      {c.leads > 0 && (
        <span className="absolute inset-x-3 text-3xs leading-[14px] font-medium tracking-wide text-muted-foreground uppercase" style={{ top: c.head + 4 }}>
          {tr('orgChart.lead')}
        </span>
      )}
      {c.divider !== undefined && <span className="absolute inset-x-3 h-px bg-border" style={{ top: c.divider }} />}
      {c.rows.map(({ person: p, y, h }) => (
        <button key={p.id} data-person={p.id} className={cn('absolute flex w-full items-center gap-2.5 px-3 text-left hover:bg-muted/60', p.former && 'opacity-55', selected.has(p.id) && 'bg-[#2563eb]/10')} style={{ top: y, height: h }} onClick={(e) => onOpen(p.id, e)}>
          <span className="flex w-[34px] shrink-0 justify-center">
            <ThingAvatar thing={getThing(doc, p.id)} size={26} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm leading-[17px] break-words">{p.name}</span>
            {p.sub && <span className="line-clamp-2 text-2xs leading-[14px] break-words text-muted-foreground">{p.sub}</span>}
            {p.roles.map((role) => (
              <span key={role} className="mt-0.5 flex">
                <span className="line-clamp-3 rounded-lg bg-muted px-1.5 py-px text-2xs leading-[14px] break-words text-muted-foreground">{role}</span>
              </span>
            ))}
          </span>
        </button>
      ))}
      {(c.more > 0 || (c.open && c.h > (c.rows.at(-1)?.y ?? 0) + (c.rows.at(-1)?.h ?? 0) + CARD.PAD)) && (
        <button className="absolute block w-full px-3 pl-[56px] text-left text-xs text-muted-foreground hover:text-foreground" style={{ height: CARD.MORE, bottom: CARD.PAD }} onClick={onMore}>
          {c.more > 0 ? tr('orgChart.n-more-persons', { n: c.more }) : tr('common.show-less')}
        </button>
      )}
    </div>
  )
}
