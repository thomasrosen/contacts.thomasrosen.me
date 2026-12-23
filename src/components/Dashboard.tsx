import { Check, ChevronDown, Search, Users, X } from 'lucide-react'
import { useKeptScroll } from '@/state/ui'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { facetParts, type AdrFacet } from '@/model/address'
import { computeDashboard, type Bucket, type PlaceBucket, type LanguageBucket } from '@/model/dashboard'
import { collator, displayName, getThing, isDeleted, kindOf, liveCategories, liveLinks, liveThings, linksOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { ALL_SCOPE, computeStats, scopeOf, type StatsScope } from '@/model/stats'
import { Dot } from './Categories'
import { ThingAvatar } from './ThingAvatar'
import { MainViewNav } from './MainViewSwitch'

/*
 * The statistics view: next to list, graph and map, a page of numbers about everyone. One colour
 * for every bar (the categories keep their own dots), counts in the text colour, and long lists
 * cut to a few rows that open on a click. Every name opens that person in the side panel; towns
 * and countries open everyone who lived there.
 */

const fmt = (x: number, d = 0) => x.toLocaleString('de-DE', { maximumFractionDigits: d })
const pct = (x: number) => `${Math.round(x * 100)} %`
const people = (n: number) => `${fmt(n)} ${n === 1 ? 'Person' : 'Personen'}`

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
          + {ids.length - shown.length} weitere
        </button>
      )}
    </div>
  )
}

function Card({ title, meta, children, className }: { title: ReactNode; meta?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('mb-4 break-inside-avoid rounded-2xl bg-card p-4 text-card-foreground ring-1 ring-foreground/[0.07] sm:p-5', className)}>
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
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
      {open ? 'Weniger anzeigen' : `Alle ${fmt(total)} anzeigen`}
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
  if (!items.length) return <Empty>Noch keine Adressen mit {facet === 'country' ? 'Land' : 'Ort'}.</Empty>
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
            title={`Alle, die in ${b.label} gelebt haben`}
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
  if (!items.length) return <Empty>Noch keine Sprachen eingetragen.</Empty>
  return (
    <BarList
      limit={limit}
      items={items.map((b) => ({
        key: b.key,
        value: b.ids.length,
        sub: b.native.length ? `${fmt(b.native.length)} als Muttersprache` : undefined,
        label: (
          <button
            type="button"
            className="min-w-0 truncate text-left underline decoration-foreground/20 underline-offset-[3px] hover:decoration-foreground"
            title={`Alle, die ${b.label} sprechen`}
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
  if (!total) return <Empty>Noch keine Geburtstage eingetragen.</Empty>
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
            am häufigsten: <span className="font-medium text-foreground">{items.reduce((a, b) => (b.ids.length > a.ids.length ? b : a)).label}</span> · antippen für Namen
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
              {values && !many && n > 0 && <span className={cn('mb-1 text-[11px] font-medium tabular-nums transition-opacity', dim && 'opacity-40')}>{n}</span>}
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
      <div className={cn('relative mt-1.5 flex text-[11px] text-muted-foreground', many ? 'h-4 gap-px' : 'gap-1.5 sm:gap-2')}>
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
    <Card title="Geburtstag nach Wochentag" meta={<Segmented value={mode} onChange={setMode} options={[['now', String(d.thisYear)], ['born', 'bei Geburt']]} />}>
      <Columns key={mode} items={mode === 'now' ? d.weekdaysNow : d.weekdaysBorn} short={(b) => b.label.slice(0, 2)} />
    </Card>
  )
}

function UpcomingCard({ d }: { d: ReturnType<typeof computeDashboard> }) {
  const [open, setOpen] = useState(false)
  const list = d.upcoming.slice(0, open ? 30 : 5)
  const month = new Intl.DateTimeFormat('de-DE', { month: 'short' })
  const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' })
  return (
    <Card title="Nächste Geburtstage">
      {!list.length ? (
        <Empty>Noch keine Geburtstage eingetragen.</Empty>
      ) : (
        <>
          <ul className="grid gap-2.5">
            {list.map((u) => (
              <li key={u.id} className="flex items-center gap-3 text-sm">
                <span className="flex w-11 shrink-0 flex-col items-center rounded-lg bg-foreground/[0.06] py-1 leading-none">
                  <span className="text-[15px] font-semibold tabular-nums">{u.date.getDate()}</span>
                  <span className="mt-0.5 text-[10px] text-muted-foreground uppercase">{month.format(u.date).replace('.', '')}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <PersonLink id={u.id} className="block max-w-full" />
                  <span className="block text-xs text-muted-foreground">
                    {weekday.format(u.date)}, {u.days === 0 ? 'heute' : u.days === 1 ? 'morgen' : `in ${u.days} Tagen`}
                    {u.turns !== undefined && ` · wird ${u.turns}`}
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
        <span className="text-xs text-muted-foreground tabular-nums">{to ? `${from}–${to}` : from > 0 ? `ab ${from}` : ''}</span>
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
                {open ? 'weniger' : names.length > 10 ? 'Top 10' : `alle ${names.length}`}
              </button>
            </li>
          )}
        </ol>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">Keine Vornamen eingetragen.</p>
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
  return (
    <Card title="Beliebteste Vornamen" meta={`${people(d.withYear)} mit Geburtsjahr`}>
      <ul className="divide-y divide-foreground/[0.07]">
        <GenerationRow label="Alle" from={0} count={d.persons} names={d.firstNames} />
        {/* newest first: that is where names change fastest */}
        {[...d.generations].reverse().map((g) => (
          <GenerationRow key={g.key} label={g.label} from={g.from} to={g.key === 'beta' ? undefined : g.to} count={g.count} names={g.names} />
        ))}
      </ul>
      <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
        Generationen nach Pew Research Center: Gen Z 1997–2012, Millennials 1981–1996, Gen X 1965–1980, Babyboomer 1946–1964, Silent 1928–1945, Greatest
        1901–1927. Für Gen Beta (ab 2025) und Gen Alpha (2013–2024) gibt es keine offizielle Grenze, hier die übliche nach McCrindle.
      </p>
    </Card>
  )
}

function Kpi({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="rounded-2xl bg-card px-4 py-3.5 ring-1 ring-foreground/[0.07] sm:px-5 sm:py-4">
      <div className="text-[28px] leading-none font-semibold tracking-tight tabular-nums sm:text-[32px]">{value}</div>
      <div className="mt-1.5 text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

// ---------------------------------------------------------------- what the numbers are about

/** Everyone, or the people connected to one person or organisation: a list with a search, you first. */
function FocusPicker({ focus, onChange }: { focus: string | null; onChange: (id: string | null) => void }) {
  const { doc, user } = useApp()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const things = useMemo(
    () =>
      open
        ? [...liveThings(doc, KIND.person), ...liveThings(doc, KIND.org)]
            .map(([id, t]) => ({ id, t, name: displayName(t), org: kindOf(t) === KIND.org }))
            .sort((a, b) => (a.id === user ? -1 : b.id === user ? 1 : collator.compare(a.name, b.name)))
        : [],
    [doc, user, open],
  )
  const needle = q.trim().toLowerCase()
  const hits = (needle ? things.filter((x) => x.name.toLowerCase().includes(needle)) : things).slice(0, 80)
  const current = focus ? getThing(doc, focus) : undefined
  const pick = (id: string | null) => {
    onChange(id)
    setOpen(false)
    setQ('')
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* an organisation's square picture sits a little further in, so its corners follow the round button */}
      <PopoverTrigger className={cn(pickerButton, !current ? 'pl-3.5' : kindOf(current) === KIND.org ? 'pl-1.5' : 'pl-1')}>
        {current ? (
          <>
            <ThingAvatar thing={current} size={kindOf(current) === KIND.org ? 28 : 32} />
            <span className="truncate">
              <span className="text-muted-foreground">verbunden mit </span>
              <span className="font-medium">{focus === user ? 'dir' : displayName(current)}</span>
            </span>
          </>
        ) : (
          <>
            <Users className="size-4 text-muted-foreground" />
            <span className="font-medium">Alle Personen</span>
          </>
        )}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)] gap-1 p-1.5">
        <label className="flex items-center gap-2 rounded-md bg-foreground/[0.05] px-2.5">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
            placeholder="Person oder Organisation suchen…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && hits[0] && pick(hits[0].id)}
          />
        </label>
        <div className="max-h-[min(22rem,60svh)] overflow-y-auto overscroll-contain">
          {!needle && (
            <PickRow active={!focus} onClick={() => pick(null)}>
              <span className="flex size-7 items-center justify-center rounded-full bg-foreground/[0.06]">
                <Users className="size-4" />
              </span>
              <span className="flex-1">Alle Personen</span>
            </PickRow>
          )}
          {hits.map((x) => (
            <PickRow key={x.id} active={focus === x.id} onClick={() => pick(x.id)}>
              <ThingAvatar thing={x.t} size={28} />
              <span className="min-w-0 flex-1 truncate">
                {x.name}
                {x.id === user && <span className="text-muted-foreground"> (du)</span>}
              </span>
              {x.org && <span className="text-xs text-muted-foreground">Organisation</span>}
            </PickRow>
          ))}
          {!hits.length && <p className="px-2.5 py-3 text-sm text-muted-foreground">Niemand gefunden.</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function PickRow({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-foreground/[0.05]" onClick={onClick}>
      {children}
      {active && <Check className="size-4 shrink-0" />}
    </button>
  )
}

/** The look of both pickers above the numbers: white like the tiles below, round. */
const pickerButton =
  'flex h-10 max-w-full min-w-0 items-center gap-2 rounded-full bg-card pr-3 text-sm ring-1 ring-foreground/[0.07] outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-foreground/25 data-[popup-open]:bg-foreground/[0.03]'

/**
 * Kinds of connection that count (none chosen = all), in a dropdown. With a person or
 * organisation chosen, the kinds they have come first (with how many), then the others; each
 * part alphabetical. The choice stays when another person is chosen.
 */
function CategoryPicker({ cats, focus, onChange }: { cats: string[]; focus: string | null; onChange: (cats: string[]) => void }) {
  const { doc, user } = useApp()
  const all = liveCategories(doc)
  const counts = new Map<string, number>()
  for (const l of focus ? linksOf(doc, focus) : liveLinks(doc)) counts.set(l.category, (counts.get(l.category) ?? 0) + 1)
  const byLabel = (a: { label: string }, b: { label: string }) => collator.compare(a.label, b.label)
  const used = all.filter((c) => counts.has(c.id)).sort(byLabel)
  const unused = all.filter((c) => !counts.has(c.id)).sort(byLabel)
  const chosen = all.filter((c) => cats.includes(c.id))
  const toggle = (id: string) => onChange(cats.includes(id) ? cats.filter((x) => x !== id) : [...cats, id])
  const focusName = focus ? (focus === user ? 'dir' : displayName(getThing(doc, focus))) : ''
  const row = (c: (typeof all)[number]) => (
    <PickRow key={c.id} active={cats.includes(c.id)} onClick={() => toggle(c.id)}>
      <span className="flex size-7 shrink-0 items-center justify-center">
        <Dot color={c.color} />
      </span>
      <span className="min-w-0 flex-1 truncate">{c.label}</span>
      {counts.has(c.id) && <span className="text-xs text-muted-foreground tabular-nums">{fmt(counts.get(c.id)!)}</span>}
    </PickRow>
  )
  return (
    <Popover>
      <PopoverTrigger className={cn(pickerButton, 'pl-3.5')}>
        {chosen.length === 1 ? (
          <>
            <Dot color={chosen[0].color} />
            <span className="truncate font-medium">{chosen[0].label}</span>
          </>
        ) : chosen.length > 1 ? (
          <>
            {/* the colours of the chosen kinds, overlapping */}
            <span className="flex shrink-0 -space-x-1">
              {chosen.slice(0, 5).map((c) => (
                <span key={c.id} className="size-3 rounded-full ring-2 ring-card" style={{ background: c.color }} />
              ))}
            </span>
            <span className="truncate font-medium">Verbindungsarten wählen</span>
          </>
        ) : (
          <span className="truncate font-medium">Alle Verbindungsarten</span>
        )}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-1.5rem)] gap-0 p-1.5">
        <div className="max-h-[min(24rem,60svh)] overflow-y-auto overscroll-contain">
          <PickRow active={!cats.length} onClick={() => onChange([])}>
            <span className="flex size-7 shrink-0 items-center justify-center">
              <span className="size-2.5 rounded-full ring-1 ring-foreground/30" />
            </span>
            <span className="flex-1">Alle Verbindungsarten</span>
          </PickRow>
          {used.length > 0 && <p className="px-1.5 pt-2.5 pb-1 text-xs text-muted-foreground">{focus ? `Bei ${focusName}` : 'Verwendet'}</p>}
          {used.map(row)}
          {unused.length > 0 && <p className="px-1.5 pt-2.5 pb-1 text-xs text-muted-foreground">{used.length ? 'Weitere' : 'Verbindungsarten'}</p>}
          {unused.map(row)}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function loadScope(): StatsScope {
  try {
    const v = JSON.parse(localStorage.getItem('statsScope') ?? '')
    return { focus: typeof v.focus === 'string' ? v.focus : null, cats: Array.isArray(v.cats) ? v.cats.filter((x: unknown) => typeof x === 'string') : [] }
  } catch {
    return ALL_SCOPE
  }
}

// ---------------------------------------------------------------- the view

export function Dashboard() {
  const { doc, user, compact, selection } = useApp()
  // the numbers follow changes, but not on every keystroke (the degrees of separation take a moment)
  const version = useDocVersion(doc, { throttleMs: 2000 })
  const [rawScope, setScope] = useState<StatsScope>(loadScope)
  useEffect(() => localStorage.setItem('statsScope', JSON.stringify(rawScope)), [rawScope])
  // a chosen person or kind that was deleted meanwhile no longer narrows anything
  const scope = useMemo<StatsScope>(() => {
    const live = new Set(liveCategories(doc).map((c) => c.id))
    return { focus: rawScope.focus && !isDeleted(getThing(doc, rawScope.focus)) ? rawScope.focus : null, cats: rawScope.cats.filter((c) => live.has(c)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, rawScope, version])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scoped = useMemo(() => scopeOf(doc, scope), [doc, scope, version])
  const s = useMemo(() => computeStats(doc, scoped), [doc, scoped])
  const d = useMemo(() => computeDashboard(doc, scoped.all ? undefined : scoped.ids), [doc, scoped])
  const editing = selection.kind !== 'none'
  const scrollRef = useRef<HTMLDivElement>(null)
  useKeptScroll(scrollRef, 'statsScroll')
  const focusName = scope.focus ? (scope.focus === user ? 'dir' : displayName(getThing(doc, scope.focus))) : ''
  const catNames = liveCategories(doc).filter((c) => scope.cats.includes(c.id)).map((c) => c.label)
  const subtitle = scoped.all
    ? `Alles über deine ${fmt(s.persons)} Kontakte auf einen Blick.`
    : `${people(s.persons)}${scope.focus ? `, verbunden mit ${focusName}` : ''}${catNames.length ? ` · nur Verbindungen: ${catNames.join(', ')}` : ''}`

  return (
    <div className="absolute inset-0 bg-[#fafafa] pl-(--pane-l) dark:bg-background">
      <div ref={scrollRef} className="h-full overflow-y-auto overscroll-contain">
        <div
          className={cn(
            '@container mx-auto max-w-[84rem] pr-(--edge-r) pl-(--edge-l) transition-[padding] duration-200 sm:pr-6 sm:pl-6',
            // desktop: the editor floats on the right; the page moves out of its way
            editing && !compact && 'sm:pr-[27.5rem]',
          )}
          style={{ paddingTop: compact ? 'calc(var(--toolbar-top) + 0.75rem)' : 'calc(var(--toolbar-top) + 4.5rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}
        >
          <header className="mb-5 px-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Statistik</h1>
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          </header>

          <div className="mb-6 px-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <FocusPicker focus={scope.focus} onChange={(focus) => setScope({ ...scope, focus })} />
              <CategoryPicker cats={scope.cats} focus={scope.focus} onChange={(cats) => setScope({ ...scope, cats })} />
              {!scoped.all && (
                <button type="button" className="flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => setScope(ALL_SCOPE)}>
                  <X className="size-3.5" /> Zurücksetzen
                </button>
              )}
            </div>
          </div>

          <div className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Kpi value={fmt(s.persons)} label="Personen" />
            <Kpi value={fmt(s.orgs)} label="Organisationen" />
            <Kpi value={fmt(s.links)} label="Verbindungen" />
            <Kpi value={d.withYear ? fmt(d.avgAge) : '–'} label={d.withYear ? `Jahre im Schnitt (${fmt(d.withYear)} bekannt)` : 'Durchschnittsalter'} />
          </div>

          <Group title="Geburtstage & Namen">
            <Card title="Geburtsjahre" meta={d.birthYears.length ? `${d.birthYears[0].label}–${d.birthYears[d.birthYears.length - 1].label}` : undefined}>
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
            <Card title="Geburtstag nach Monat" meta={people(d.birthdays)}>
              <Columns items={d.months} short={(b) => (b.label.length > 4 ? b.label.slice(0, 3) : b.label)} />
            </Card>
            <WeekdayCard d={d} />
            <UpcomingCard d={d} />
            <GenerationsCard d={d} />
          </Group>

          <Group title="Wo alle gelebt haben">
            <Card title="Städte" meta={`${fmt(d.cities.length)} Orte`}>
              <PlaceList items={d.cities} facet="locality" />
            </Card>
            <Card title="Länder" meta={`${fmt(d.countries.length)} ${d.countries.length === 1 ? 'Land' : 'Länder'}`}>
              <PlaceList items={d.countries} facet="country" />
            </Card>
            <p className="mb-4 break-inside-avoid px-1 text-xs leading-relaxed text-muted-foreground">
              Gezählt wird jede Person einmal pro Ort, an dem sie gewohnt hat, aufgewachsen oder geboren ist (Arbeitsadressen nicht). {fmt(d.withPlace)} von{' '}
              {fmt(d.persons)} Personen haben so eine Adresse.
            </p>
          </Group>

          <Group title="Sprachen">
            <Card title="Sprachen und Dialekte" meta={`${fmt(d.languages.length)} ${d.languages.length === 1 ? 'Sprache' : 'Sprachen'}`}>
              <LanguageList items={d.languages} />
            </Card>
            {d.languageCounts.length > 0 && (
              <Card title="Sprachen pro Person" meta={people(d.withLanguage)}>
                <Columns items={d.languageCounts} short={(b) => b.label} />
              </Card>
            )}
            <p className="mb-4 break-inside-avoid px-1 text-xs leading-relaxed text-muted-foreground">
              Jede Person zählt einmal pro Sprache, egal wie viele Stufen eingetragen sind. {fmt(d.withLanguage)} von {fmt(d.persons)} Personen haben eine Sprache.
            </p>
          </Group>

          <Group title="Netzwerk">
            <Card title="Verbindungen" meta={`${fmt(s.links)} insgesamt`}>
              <BarList
                max={s.links || 1}
                items={[
                  { key: 'p', label: 'zwischen Personen', value: s.personLinks, share: s.links ? s.personLinks / s.links : 0 },
                  { key: 'o', label: 'zu Organisationen', value: s.orgLinks, share: s.links ? s.orgLinks / s.links : 0 },
                ]}
              />
            </Card>
            <Card title="Verbindungen nach Art">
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
                        am häufigsten:{' '}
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
                <Empty>Noch keine Verbindungen.</Empty>
              )}
            </Card>
            <Card title="Grade der Trennung" meta={s.separation.sampled ? 'in Schritten, geschätzt' : 'in Schritten'}>
              <dl className="grid grid-cols-3 gap-3">
                {[
                  ['Durchschnitt', fmt(s.separation.avg, 1)],
                  ['Kürzeste', fmt(s.separation.min)],
                  ['Längste', fmt(s.separation.max)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dd className="text-2xl font-semibold tracking-tight tabular-nums">{v}</dd>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                  </div>
                ))}
              </dl>
              <div className="mt-5">
                <BarList max={1} items={[{ key: 'r', label: 'Paare, die sich erreichen', value: s.separation.reachedShare, display: pct(s.separation.reachedShare) }]} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{people(s.separation.isolated)} ohne Verbindung zu anderen Personen.</p>
            </Card>
          </Group>

          <Group title="Daten">
            <Card title="Was wir wissen" meta="von allen Personen">
              <BarList limit={6} max={s.persons || 1} items={s.coverage.map((c) => ({ key: c.label, label: c.label, value: c.n, share: c.share }))} />
            </Card>
            <Card title="Wer hat beigetragen" meta={`${fmt(s.contribTotal)} Änderungen`}>
              <BarList
                limit={5}
                items={s.contributors.map((c) => ({ key: c.id || c.name, label: <PersonLink id={c.id}>{c.name}</PersonLink>, value: c.n, share: c.share }))}
              />
            </Card>
          </Group>
        </div>
      </div>

      {/* phone: the page scrolls under the floating header; a soft fade keeps the header readable */}
      {compact && <div className="pointer-events-none absolute inset-x-0 top-0 h-[calc(var(--toolbar-top)-0.5rem)] bg-gradient-to-b from-[#fafafa] via-[#fafafa]/85 to-transparent dark:from-background dark:via-background/85" />}
      {/* desktop: graph, map, statistics */}
      <div className="pointer-events-none absolute top-3 right-(--edge-r) left-[calc(var(--pane-l,0px)+var(--edge-l))] flex gap-2 [&>*]:pointer-events-auto" style={{ top: 'var(--toolbar-top)' }}>
        <MainViewNav />
      </div>
    </div>
  )
}
