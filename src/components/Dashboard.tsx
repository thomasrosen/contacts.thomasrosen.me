import { MONTHS_TINY, WEEKDAYS as WEEKDAY_NAMES } from '@/i18n/when'
import { locale, tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { ChevronDown } from '@/components/icons'
import { useKeptScroll } from '@/state/ui'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { facetParts, type AdrFacet } from '@/model/address'
import { computeDashboard, type Bucket, type PlaceBucket, type LanguageBucket } from '@/model/dashboard'
import { displayName, getThing } from '@/model/ops'
import { computeStats, scopeOf } from '@/model/stats'
import { Dot } from './Categories'
import { Storage } from './StorageCards'

/*
 * The statistics view: next to list, graph and map, a page of numbers about everyone. One colour
 * for every bar (the categories keep their own dots), counts in the text colour, and long lists
 * cut to a few rows that open on a click. Every name opens that person in the side panel; towns
 * and countries open everyone who lived there.
 */

const fmt = (x: number, d = 0) => x.toLocaleString(locale, { maximumFractionDigits: d })
const pct = (x: number) => `${Math.round(x * 100)} %`
const people = (n: number) => tr('common.n-persons-count', { n: fmt(n) })

/** the one colour of every bar */
const BAR = 'bg-blue-500 dark:bg-blue-400'
const TRACK = 'bg-foreground/[0.06]'

// ---------------------------------------------------------------- small pieces

/** Open in the side panel or chosen: a ring around the name. */
function useMarked(id: string) {
  const { selection, picked } = useApp()
  return picked.includes(id) || (selection.kind === 'things' && selection.ids.includes(id))
}

/** A name that opens the person in the side panel (the view stays as it is). */
function PersonLink({ id, children, className }: { id: string; children?: ReactNode; className?: string }) {
  const { doc, clickThing } = useApp()
  const marked = useMarked(id)
  if (!id || !getThing(doc, id)) return <span className={className}>{children}</span>
  return (
    <button
      type="button"
      data-person-menu={id}
      className={cn('min-w-0 truncate text-left underline decoration-foreground/20 underline-offset-[3px] transition-colors hover:decoration-foreground', marked && 'rounded-full no-underline outline-2 outline-offset-3 outline-blue-600', className)}
      onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey || e.shiftKey)}
    >
      {children ?? displayName(getThing(doc, id))}
    </button>
  )
}

/** The people behind a bar, as small pills; more than `limit` open on a click. */
function PeoplePills({ ids, limit = 24 }: { ids: string[]; limit?: number }) {
  const { doc, clickThing, selection, picked } = useApp()
  const marked = new Set([...(selection.kind === 'things' ? selection.ids : []), ...picked])
  const [all, setAll] = useState(false)
  const shown = all ? ids : ids.slice(0, limit)
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((id) => (
        <button
          key={id}
          type="button"
          data-person-menu={id}
          className={cn('max-w-full truncate rounded-full bg-foreground/[0.06] px-2.5 py-1 text-xs transition-colors hover:bg-foreground/10', marked.has(id) && 'outline-2 outline-blue-600')}
          onClick={(e) => clickThing(id, e.metaKey || e.ctrlKey || e.shiftKey)}
        >
          {displayName(getThing(doc, id))}
        </button>
      ))}
      {ids.length > shown.length && (
        <button type="button" className="rounded-full px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setAll(true)}>
          + {tr('common.n-more', { x: ids.length - shown.length })}
        </button>
      )}
    </div>
  )
}

function Card({ title, meta, children, className }: { title: ReactNode; meta?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mb-4 break-inside-avoid rounded-2xl bg-card p-4 text-card-foreground ring-1 ring-foreground/[0.07] sm:p-5', className)}>
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {meta && <div className="shrink-0 text-xs text-muted-foreground">{meta}</div>}
      </header>
      {children}
    </section>
  )
}

/** „Alle 23 anzeigen“ / „Weniger“ */
function MoreToggle({ open, total, onToggle }: { open: boolean; total: number; onToggle: () => void }) {
  return (
    <button type="button" className="mt-3 flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground" onClick={onToggle}>
      <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      {open ? tr('common.show-less') : tr('common.show-all-n', { n: fmt(total) })}
    </button>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8 first:mt-0">
      <h2 className="mb-3 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>
      {/* as many columns as fit next to the list and the editor (container, not window width) */}
      <div className="gap-4 @2xl:columns-2 @[70rem]:columns-3">{children}</div>
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

// ---------------------------------------------------------------- horizontal bars

type BarItem = { key: string; label: ReactNode; value: number; display?: ReactNode; share?: number; sub?: ReactNode }

/** Rows of label + number with a thin bar under each; the first `limit` rows, the rest on a click. */
function BarList({ items, limit = 5, max }: { items: BarItem[]; limit?: number; max?: number }) {
  const [open, setOpen] = useState(false)
  const top = max ?? Math.max(1, ...items.map((i) => i.value))
  const shown = open ? items : items.slice(0, limit)
  return (
    <div>
      <ul className="grid gap-3">
        {shown.map((i) => (
          <li key={i.key} className="text-sm">
            <div className="flex items-baseline gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-2">{i.label}</span>
              <span className="font-medium tabular-nums">{i.display ?? fmt(i.value)}</span>
              {i.share !== undefined && <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{pct(i.share)}</span>}
            </div>
            <div className={cn('mt-1.5 h-1.5 overflow-hidden rounded-full', TRACK)}>
              <div className={cn('h-full rounded-full', BAR)} style={{ width: `${Math.max(i.value > 0 ? 1.5 : 0, (i.value / top) * 100)}%` }} />
            </div>
            {i.sub && <div className="mt-1 text-xs text-muted-foreground">{i.sub}</div>}
          </li>
        ))}
      </ul>
      {items.length > limit && <MoreToggle open={open} total={items.length} onToggle={() => setOpen(!open)} />}
    </div>
  )
}

/** Towns or countries: the name opens everyone who lived there in the side panel. */
function PlaceList({ items, facet, limit = 6 }: { items: PlaceBucket[]; facet: AdrFacet; limit?: number }) {
  const { select } = useApp()
  if (!items.length) return <Empty>{tr('dashboard.no-addresses', { x: facet === 'country' ? tr('common.country') : tr('common.place') })}</Empty>
  return (
    <BarList
      limit={limit}
      items={items.map((b) => ({
        key: b.key,
        value: b.ids.length,
        label: (
          <button
            type="button"
            className="min-w-0 truncate text-left underline decoration-foreground/20 underline-offset-[3px] hover:decoration-foreground"
            title={tr('dashboard.all-lived', { label: b.label })}
            onClick={() => select({ kind: 'adr', facet, parts: facetParts(facet, b.parts) })}
          >
            {b.label}
          </button>
        ),
      }))}
    />
  )
}

/** Languages: the name opens everyone who speaks it in the side panel. */
function LanguageList({ items, limit = 6 }: { items: LanguageBucket[]; limit?: number }) {
  const { select } = useApp()
  if (!items.length) return <Empty>{tr('dashboard.no-languages')}</Empty>
  return (
    <BarList
      limit={limit}
      items={items.map((b) => ({
        key: b.key,
        value: b.ids.length,
        sub: b.native.length ? tr('dashboard.n-native', { n: fmt(b.native.length) }) : undefined,
        label: (
          <button
            type="button"
            className="min-w-0 truncate text-left underline decoration-foreground/20 underline-offset-[3px] hover:decoration-foreground"
            title={tr('dashboard.all-speak', { label: b.label })}
            onClick={() => select({ kind: 'lang', tag: b.tag, custom: b.custom || undefined })}
          >
            {b.label}
          </button>
        ),
      }))}
    />
  )
}

// ---------------------------------------------------------------- columns

/**
 * A column chart: one column per bucket, its count above it (few columns) or in the line above
 * the chart while hovered (many columns). A click on a column lists its people below.
 */
function Columns({ items, short, ticks, values = true, height = 'h-36' }: { items: Bucket[]; short: (b: Bucket, i: number) => string; ticks?: (b: Bucket, i: number) => boolean; values?: boolean; height?: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const top = Math.max(1, ...items.map((b) => b.ids.length))
  const focus = hover ?? picked
  const many = items.length > 16
  const total = items.reduce((a, b) => a + b.ids.length, 0)
  if (!total) return <Empty>{tr('dashboard.no-birthdays')}</Empty>
  return (
    <div>
      {/* readout: what is under the pointer, or what is picked */}
      <div className="mb-2 h-5 text-xs text-muted-foreground">
        {focus !== null ? (
          <>
            <span className="font-medium text-foreground">{items[focus].label}</span> · {people(items[focus].ids.length)}
          </>
        ) : (
          <>
            {trx('dashboard.most-common-tap', { x: <span className="font-medium text-foreground">{items.reduce((a, b) => (b.ids.length > a.ids.length ? b : a)).label}</span> })}
          </>
        )}
      </div>
      <div className={cn('flex items-end border-b border-foreground/15', height, many ? 'gap-px' : 'gap-1.5 sm:gap-2')} onPointerLeave={() => setHover(null)}>
        {items.map((b, i) => {
          const n = b.ids.length
          const dim = focus !== null && focus !== i
          return (
            <button
              key={b.key}
              type="button"
              aria-label={`${b.label}: ${people(n)}`}
              aria-pressed={picked === i}
              disabled={!n}
              className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none"
              onPointerEnter={(e) => e.pointerType === 'mouse' && n > 0 && setHover(i)}
              onFocus={() => n > 0 && setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => setPicked(picked === i ? null : i)}
            >
              {values && !many && n > 0 && <span className={cn('mb-1 text-2xs font-medium tabular-nums transition-opacity', dim && 'opacity-40')}>{n}</span>}
              <span
                className={cn('w-full transition-opacity', many ? 'rounded-t-[2px]' : 'rounded-t-[4px]', n ? BAR : '', dim && 'opacity-30', !many && 'max-w-10')}
                style={{ height: n ? `${Math.max(3, (n / top) * (values && !many ? 82 : 100))}%` : 0 }}
              />
              {/* wider target than the thin columns */}
              <span className="absolute inset-x-[-1px] inset-y-0" />
            </button>
          )
        })}
      </div>
      <div className={cn('relative mt-1.5 flex text-2xs text-muted-foreground', many ? 'h-4 gap-px' : 'gap-1.5 sm:gap-2')}>
        {items.map((b, i) =>
          many ? (
            <span key={b.key} className="relative min-w-0 flex-1">
              {ticks?.(b, i) && <span className="absolute left-1/2 -translate-x-1/2 tabular-nums">{short(b, i)}</span>}
            </span>
          ) : (
            <span key={b.key} className={cn('min-w-0 flex-1 text-center whitespace-nowrap', picked === i && 'font-medium text-foreground')}>
              {short(b, i)}
            </span>
          ),
        )}
      </div>
      {picked !== null && items[picked].ids.length > 0 && (
        <div className="mt-4 animate-in duration-150 fade-in-0">
          <PeoplePills ids={items[picked].ids} />
        </div>
      )}
    </div>
  )
}

/** Two or three choices in a small grey pill (as in the graph's view options). */
function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md bg-muted p-0.5 text-xs">
      {options.map(([v, label]) => (
        <button key={v} type="button" className={cn('rounded px-2 py-0.5 text-muted-foreground', value === v && 'bg-background text-foreground shadow-xs')} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- cards

function WeekdayCard({ d }: { d: ReturnType<typeof computeDashboard> }) {
  const [mode, setMode] = useState<'now' | 'born'>('now')
  return (
    <Card title={tr('dashboard.birthday-weekday')} meta={<Segmented value={mode} onChange={setMode} options={[['now', String(d.thisYear)], ['born', tr('dashboard.at-birth')]]} />}>
      <Columns key={mode} items={mode === 'now' ? d.weekdaysNow : d.weekdaysBorn} short={(b) => b.label.slice(0, 2)} />
    </Card>
  )
}

function UpcomingCard({ d }: { d: ReturnType<typeof computeDashboard> }) {
  const [open, setOpen] = useState(false)
  const list = d.upcoming.slice(0, open ? 30 : 5)
  return (
    <Card title={tr('dashboard.next-birthdays')}>
      {!list.length ? (
        <Empty>{tr('dashboard.no-birthdays')}</Empty>
      ) : (
        <>
          <ul className="grid gap-2.5">
            {list.map((u) => (
              <li key={u.id} className="flex items-center gap-3 text-sm">
                <span className="flex w-11 shrink-0 flex-col items-center rounded-lg bg-foreground/[0.06] py-1 leading-none">
                  <span className="text-base font-semibold tabular-nums">{u.date.getDate()}</span>
                  <span className="mt-0.5 text-3xs text-muted-foreground uppercase">{MONTHS_TINY[u.date.getMonth()]}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <PersonLink id={u.id} className="block max-w-full" />
                  <span className="block text-xs text-muted-foreground">
                    {WEEKDAY_NAMES[u.date.getDay()]}, {u.days === 0 ? tr('common.today-lower') : u.days === 1 ? tr('common.tomorrow-lower') : tr('common.in-days', { days: u.days })}
                    {u.turns !== undefined && tr('dashboard.turns', { n: u.turns })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {d.upcoming.length > 5 && <MoreToggle open={open} total={Math.min(30, d.upcoming.length)} onToggle={() => setOpen(!open)} />}
        </>
      )}
    </Card>
  )
}

/** One generation: its years, how many, the most common first names (click: who). */
function GenerationRow({ label, from, to, count, names }: { label: string; from: number; to?: number; count: number; names: Bucket[] }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const shown = names.slice(0, open ? 10 : 3)
  const pickedIds = names.find((n) => n.key === picked)?.ids ?? []
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{to ? `${from}–${to}` : from > 0 ? tr('dashboard.from-n', { n: from }) : ''}</span>
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground tabular-nums">{people(count)}</span>
      </div>
      {shown.length > 0 ? (
        <ol className="mt-2 flex flex-wrap gap-1.5">
          {shown.map((n, i) => (
            <li key={n.key}>
              <button
                type="button"
                aria-pressed={picked === n.key}
                className={cn(
                  'flex items-baseline gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors',
                  picked === n.key ? 'bg-foreground text-background' : 'bg-foreground/[0.06] hover:bg-foreground/10',
                )}
                onClick={() => setPicked(picked === n.key ? null : n.key)}
              >
                <span className={cn('tabular-nums', picked === n.key ? 'opacity-60' : 'text-muted-foreground')}>{i + 1}.</span>
                <span className="font-medium">{n.label}</span>
                <span className={cn('tabular-nums', picked === n.key ? 'opacity-60' : 'text-muted-foreground')}>{n.ids.length}</span>
              </button>
            </li>
          ))}
          {names.length > 3 && (
            <li>
              <button type="button" className="rounded-full px-2 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)}>
                {open ? tr('dashboard.less') : names.length > 10 ? tr('dashboard.top-10') : tr('dashboard.all-n', { n: names.length })}
              </button>
            </li>
          )}
        </ol>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">{tr('dashboard.no-first-names')}</p>
      )}
      {pickedIds.length > 0 && (
        <div className="mt-2.5 animate-in duration-150 fade-in-0">
          <PeoplePills ids={pickedIds} />
        </div>
      )}
    </li>
  )
}

function GenerationsCard({ d }: { d: ReturnType<typeof computeDashboard> }) {
  const { openGenerations } = useApp()
  return (
    <Card title={tr('dashboard.popular-names')} meta={tr('dashboard.with-year', { withYear: people(d.withYear) })}>
      <ul className="divide-y divide-foreground/[0.07]">
        <GenerationRow label={tr('common.all')} from={0} count={d.persons} names={d.firstNames} />
        {/* newest first: that is where names change fastest */}
        {[...d.generations].reverse().map((g) => (
          <GenerationRow key={g.id} label={g.label || tr('common.generation')} from={g.from ?? 0} to={g.to} count={g.count} names={g.names} />
        ))}
      </ul>
      <Button variant="secondary" size="sm" className="mt-4" onClick={openGenerations}>
        {tr('dashboard.generations-manage')}
      </Button>
    </Card>
  )
}

function Kpi({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rounded-2xl bg-card px-4 py-3.5 ring-1 ring-foreground/[0.07] sm:px-5 sm:py-4">
      <div className="text-3xl leading-none font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1.5 text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

// ---------------------------------------------------------------- what the numbers are about

// ---------------------------------------------------------------- the view

export function Dashboard() {
  const { doc, compact, selection, filter } = useApp()
  // the numbers follow changes, but not on every keystroke (the degrees of separation take a moment)
  const version = useDocVersion(doc, { throttleMs: 2000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scoped = useMemo(() => scopeOf(doc, filter), [doc, filter, version])
  const s = useMemo(() => computeStats(doc, scoped), [doc, scoped])
  const d = useMemo(() => computeDashboard(doc, scoped.all ? undefined : scoped.ids), [doc, scoped])
  const editing = selection.kind !== 'none'
  const scrollRef = useRef<HTMLDivElement>(null)
  useKeptScroll(scrollRef, 'statsScroll')
  const subtitle = scoped.all ? tr('dashboard.about', { persons: fmt(s.persons) }) : people(s.persons)

  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div ref={scrollRef} className="h-full overflow-y-auto overscroll-contain">
        <div
          className={cn(
            '@container mx-auto max-w-[84rem] pr-(--edge-r) pl-(--edge-l) transition-[padding] duration-200 sm:pr-6 sm:pl-6',
            // desktop: the editor floats on the right; the page moves out of its way
            editing && !compact && 'sm:pr-[27.5rem]',
          )}
          style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}
        >
          <header className="mb-5 px-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tr('common.statistics')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          </header>

          <Storage />

          <div className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Kpi value={fmt(s.persons)} label={tr('common.persons')} />
            <Kpi value={fmt(s.orgs)} label={tr('common.orgs')} />
            <Kpi value={fmt(s.links)} label={tr('common.connections')} />
            <Kpi value={d.withYear ? fmt(d.avgAge) : '–'} label={d.withYear ? tr('dashboard.average-of', { withYear: fmt(d.withYear) }) : tr('dashboard.average-age')} />
          </div>

          <Group title={tr('dashboard.birthdays-names')}>
            <Card title={tr('dashboard.birth-years')} meta={d.birthYears.length ? `${d.birthYears[0].label}–${d.birthYears[d.birthYears.length - 1].label}` : undefined}>
              <Columns
                items={d.birthYears}
                height="h-32"
                short={(b) => b.label}
                ticks={(b, i) => {
                  const y = +b.label
                  const span = d.birthYears.length
                  // a label every 10 years (every 20 when the range is long), never at the very edge
                  return y % (span > 60 ? 20 : 10) === 0 && i > 1 && i < span - 2
                }}
              />
            </Card>
            <Card title={tr('dashboard.birthday-month')} meta={people(d.birthdays)}>
              <Columns items={d.months} short={(b) => (b.label.length > 4 ? b.label.slice(0, 3) : b.label)} />
            </Card>
            <WeekdayCard d={d} />
            <UpcomingCard d={d} />
            <GenerationsCard d={d} />
          </Group>

          <Group title={tr('dashboard.where-lived')}>
            <Card title={tr('dashboard.cities')} meta={tr('common.n-places', { n: fmt(d.cities.length) })}>
              <PlaceList items={d.cities} facet="locality" />
            </Card>
            <Card title={tr('common.countries')} meta={tr('dashboard.n-countries', { n: fmt(d.countries.length) })}>
              <PlaceList items={d.countries} facet="country" />
            </Card>
            <p className="mb-4 break-inside-avoid px-1 text-xs leading-relaxed text-muted-foreground">
              {tr('dashboard.places-about', { withPlace: fmt(d.withPlace), persons: fmt(d.persons) })}
            </p>
          </Group>

          <Group title={tr('common.languages')}>
            <Card title={tr('dashboard.languages-dialects')} meta={tr('dashboard.n-languages', { n: fmt(d.languages.length) })}>
              <LanguageList items={d.languages} />
            </Card>
            {d.languageCounts.length > 0 && (
              <Card title={tr('dashboard.languages-per-person')} meta={people(d.withLanguage)}>
                <Columns items={d.languageCounts} short={(b) => b.label} />
              </Card>
            )}
            <p className="mb-4 break-inside-avoid px-1 text-xs leading-relaxed text-muted-foreground">
              {tr('dashboard.languages-about', { withLanguage: fmt(d.withLanguage), persons: fmt(d.persons) })}
            </p>
          </Group>

          <Group title={tr('dashboard.network')}>
            <Card title={tr('common.connections')} meta={`${fmt(s.links)} insgesamt`}>
              <BarList
                max={s.links || 1}
                items={[
                  { key: 'p', label: tr('dashboard.between-persons'), value: s.personLinks, share: s.links ? s.personLinks / s.links : 0 },
                  { key: 'o', label: tr('dashboard.to-orgs'), value: s.orgLinks, share: s.links ? s.orgLinks / s.links : 0 },
                ]}
              />
            </Card>
            <Card title={tr('dashboard.by-type')}>
              {s.categories.length ? (
                <BarList
                  limit={5}
                  items={s.categories.map((c) => ({
                    key: c.id,
                    value: c.count,
                    share: c.share,
                    label: (
                      <>
                        <Dot color={c.color} /> <span className="truncate">{c.label}</span>
                      </>
                    ),
                    sub: c.top.length ? (
                      <span>
                        {tr('dashboard.most-common')}{' '}
                        {c.top.slice(0, 3).map((p, i) => (
                          <span key={p.id}>
                            {i > 0 && ', '}
                            <PersonLink id={p.id}>{p.name}</PersonLink>
                          </span>
                        ))}
                        {c.top.length > 3 && ' …'} ({c.topCount}×)
                      </span>
                    ) : undefined,
                  }))}
                />
              ) : (
                <Empty>{tr('dashboard.no-connections')}</Empty>
              )}
            </Card>
            <Card title={tr('dashboard.separation')} meta={s.separation.sampled ? tr('dashboard.in-steps-estimated') : tr('dashboard.in-steps')}>
              <dl className="grid grid-cols-3 gap-3">
                {[
                  [tr('dashboard.average'), fmt(s.separation.avg, 1)],
                  [tr('dashboard.shortest'), fmt(s.separation.min)],
                  [tr('dashboard.longest'), fmt(s.separation.max)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dd className="text-2xl font-semibold tracking-tight tabular-nums">{v}</dd>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                  </div>
                ))}
              </dl>
              <div className="mt-5">
                <BarList max={1} items={[{ key: 'r', label: tr('dashboard.pairs-reach'), value: s.separation.reachedShare, display: pct(s.separation.reachedShare) }]} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{tr('dashboard.isolated', { isolated: people(s.separation.isolated) })}</p>
            </Card>
          </Group>

          <Group title={tr('dashboard.data')}>
            <Card title={tr('dashboard.what-we-know')} meta={tr('dashboard.of-all-persons')}>
              <BarList limit={6} max={s.persons || 1} items={s.coverage.map((c) => ({ key: c.label, label: c.label, value: c.n, share: c.share }))} />
            </Card>
            <Card title={tr('dashboard.contributors')} meta={tr('dashboard.n-changes', { contribTotal: fmt(s.contribTotal) })}>
              <BarList
                limit={5}
                items={s.contributors.map((c) => ({ key: c.id || c.name, label: <PersonLink id={c.id}>{c.name}</PersonLink>, value: c.n, share: c.share }))}
              />
            </Card>
          </Group>
        </div>
      </div>

    </div>
  )
}
