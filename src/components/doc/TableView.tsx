import { GlassButton } from '@/components/glass/GlassButton'
import { locale, tr } from '@/i18n'
import { AddComment, ArrowDown, ArrowUp, Check, ChevronDown, MessageCircle, Plus, X } from '@/components/icons'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuCheckboxItem, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import type { Column, ColumnType, Media, TableInfo } from '@/model/media'
import { removeMark } from '@/model/comments'
import { mediaOf, patchMedia } from '@/model/mediaStore'
import { useMediaTexts, writtenText } from '@/model/mediaText'
import { MARK, markText, newMark, withoutMarks } from '@/model/writtenText'
import type { TableRow } from '@/model/table.worker'
import { dateText, dropYear, MONTH_NAMES, monthText, MONTHS_TINY, WEEKDAYS_TINY } from '@/i18n/when'
import type { Agg, Answer, Filter } from '@/model/table'
import { addRow, nameIndex, rereadTable, studyTable, whoIn, writeCell, type OpenTable } from '@/model/tableFile'
import { Segmented } from '../calendar/segmented'
import { useComments } from '../comments/spots'
import { newComment, showComments } from '../comments/commenting'
import { useReadOnly } from '../Grouped'
import { HelpButton, MenuHelp } from '../Help'
import { ThingIcon } from '../photo/things'
import { Loading } from './DocumentPage'
import type { TextEditorProps } from './TextEditor'

const TextEditor = lazy(() => import('./TextEditor').then((m) => ({ default: m.TextEditor })))

const TYPES: { type: ColumnType; label: string }[] = [
  { type: 'text', label: tr('common.text') },
  { type: 'number', label: tr('tableView.number') },
  { type: 'date', label: tr('common.date') },
  { type: 'duration', label: tr('tableView.duration') },
  { type: 'person', label: tr('common.person') },
  { type: 'org', label: tr('common.org') },
  { type: 'yesno', label: tr('tableView.yes-no') },
  { type: 'link', label: tr('common.link') },
  { type: 'skip', label: tr('tableView.ignore') },
]
const typeLabel = (c: Column) => (c.meter ? tr('tableView.meter') : TYPES.find((t) => t.type === c.type)?.label ?? tr('common.text'))
const isNumber = (c?: Column) => c?.type === 'number' || c?.type === 'duration'

type Shown = 'rows' | 'stats' | 'text'
/** A table: its rows, to change right there, and what it says in numbers. What a column is was guessed and can be said. */
export function TableView({ m }: { m: Media }) {
  const { doc, user } = useApp()
  useMediaTexts()
  const [table, setTable] = useState<OpenTable | null>(null)
  const [failed, setFailed] = useState('')
  const [shown, setShown] = useState<Shown>('rows')
  const [filters, setFilters] = useState<Filter[]>([])
  const [span, setSpan] = useState('')
  const header = m.props.table?.header, text = m.props.written ? writtenText(m.id) : undefined
  /** changed by whoever sits here, who then also keeps what is told about the table */
  const changed = useRef(false), comments = useComments(m.id)
  useEffect(() => {
    let on = true
    const read = () =>
      studyTable(doc, user, m).then(
        (x) => {
          if (!on) return x.close()
          setTable(x)
          setFailed('')
          const now = mediaOf(m.id)?.props.table
          if (changed.current && now) patchMedia(m.id, { by: user, props: { table: { ...now, rows: x.fresh.rows, sample: x.fresh.sample, columns: x.fresh.columns.map((c, i) => ({ ...c, ...now.columns[i], name: c.name })) } } })
          changed.current = false
        },
        (err: Error) => on && setFailed(err.message),
      )
    // not with every letter somebody types
    const timer = setTimeout(() => void read(), table ? 150 : 0)
    return () => {
      on = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready, header, text])
  useEffect(() => () => table?.close(), [table])
  const onMark: TextEditorProps['onMark'] = (mark, at, isNew) => {
    const ids = comments.filter((c) => c.at.mark === mark).map((c) => c.m.id)
    if (isNew || !ids.length) newComment({ on: m.id, mark }, at, () => void removeMark(m.id, mark))
    else showComments(ids, at)
  }
  if (failed && shown !== 'text') return <p className="py-24 text-center text-muted-foreground">{tr('tableView.unreadable')}</p>
  if (!table) return <Loading />
  const info = m.props.table ?? table.info
  const setInfo = (p: Partial<TableInfo>) => patchMedia(m.id, { by: user, props: { table: { ...info, ...p } } })
  const setColumn = (i: number, p: Partial<Column>) => setInfo({ columns: info.columns.map((c, n) => (n === i ? { ...c, ...p } : c)) })
  const chip = (label: string, remove: () => void) => (
    <GlassButton key={label} className="h-9 max-w-64 gap-1.5 pr-2.5 pl-3.5 text-sm font-medium" title={tr('common.remove')} onClick={remove}>
      <span className="truncate">{label}</span> <X className="size-4 text-muted-foreground" />
    </GlassButton>
  )
  return (
    <div className="mx-auto max-w-[90rem]">
      <div className="sticky top-0 left-0 z-10 mb-4 flex w-fit flex-wrap items-center gap-2">
        <Segmented<Shown> glass fit label={tr('common.view-label')} value={shown} options={[{ value: 'rows', label: tr('common.table') }, { value: 'stats', label: tr('tableView.analysis') }, ...(m.props.written ? [{ value: 'text' as const, label: tr('common.text') }] : [])]} onChange={setShown} itemClass="px-4!" />
        <HelpButton id="tables" />
        {shown !== 'text' && span && chip(keyText(span, true), () => setSpan(''))}
        {shown !== 'text' && filters.map((f) => chip(f.value, () => setFilters(filters.filter((x) => x !== f))))}
      </div>
      {shown === 'text' ? (
        <Suspense fallback={<Loading />}>
          <TextEditor id={m.id} raw placeholder={tr('common.text')} onMark={onMark} />
        </Suspense>
      ) : shown === 'rows' ? (
        <Rows m={m} table={table} info={info} filters={filters} span={span} setColumn={setColumn} setHeader={(header) => void rereadTable(doc, user, m, header)} onChanged={() => (changed.current = true)} onMark={onMark} />
      ) : (
        <Stats table={table} info={info} filters={filters} span={span} onSpan={setSpan} onFilter={(f) => setFilters((all) => (all.some((x) => x.col === f.col && x.value === f.value) ? all : [...all.filter((x) => x.col !== f.col), f]))} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- numbers

const NUM = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: Math.abs(n) < 100 ? 1 : 0 })
/** "3 Tage 4 Std.", "12 Std.", "45 Min." */
function hoursText(s: number) {
  return s >= 36_000 ? tr('tableView.hours', { x: NUM(s / 3600) }) : s >= 3600 ? tr('tableView.hours-minutes', { Math: Math.floor(s / 3600), Math2: Math.round((s % 3600) / 60) }) : tr('tableView.minutes', { x: NUM(s / 60) })
}
const keyText = (key: string, long = false) => {
  const [y, m, d] = key.split('-').map(Number)
  return d ? (long ? dateText({ y, m, d }, MONTH_NAMES) : dropYear(dateText({ y, m, d }, MONTH_NAMES))) : m ? (long ? monthText(y, m) : `${MONTHS_TINY[m - 1]} ${y}`) : String(y)
}
const DAYS = [...WEEKDAYS_TINY.slice(1), WEEKDAYS_TINY[0]]
const BAR = 'bg-blue-500 dark:bg-blue-400'

function Card({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-2xl bg-card p-4 shadow-xs ring-1 ring-foreground/[0.07] sm:p-5', className)}>
      <h2 className="mb-4 text-base font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

type Meter = { col?: number; agg: Agg; label: string }
function Stats({ table, info, filters, span, onSpan, onFilter }: { table: OpenTable; info: TableInfo; filters: Filter[]; span: string; onSpan: (s: string) => void; onFilter: (f: Filter) => void }) {
  const { doc, clickThing } = useApp()
  const version = useDocVersion(doc, { throttleMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const names = useMemo(() => nameIndex(doc), [doc, version])
  const { columns } = info
  const measures = useMemo<Meter[]>(
    () => [
      ...columns.flatMap((c, col) => (!isNumber(c) ? [] : c.meter ? [{ col, agg: 'sum' as const, label: tr('tableView.consumption') }] : [{ col, agg: 'sum' as const, label: tr('tableView.sum', { name: c.name }) }, { col, agg: 'avg' as const, label: tr('tableView.average', { name: c.name }) }])),
      { agg: 'count', label: tr('tableView.count') },
    ],
    [columns],
  )
  const [chosen, setChosen] = useState(0)
  const by = measures[chosen] ?? measures[0], unit = by.col === undefined ? '' : (columns[by.col].unit ?? ''), timed = by.col !== undefined && columns[by.col].type === 'duration'
  const show = (n: number) => (timed ? hoursText(n) : `${NUM(n)}${unit ? ` ${unit}` : ''}`)
  const [answer, setAnswer] = useState<Answer | null>(null)
  useEffect(() => {
    let on = true
    const date = columns.findIndex((c) => c.type === 'date')
    const tops = columns.flatMap((c, i) => (['text', 'person', 'org', 'yesno'].includes(c.type) ? [i] : []))
    void table.ask({ columns, date: date < 0 ? undefined : date, measure: by.col, agg: by.agg, filters, span: span || undefined, tops }).then((a) => on && setAnswer(a))
    return () => {
      on = false
    }
  }, [table, columns, by, filters, span])
  if (!answer) return <Loading />
  // a column in which everything is different says nothing, unless something is added up
  const tops = answer.tops.filter((t) => t.distinct > 1 && (t.distinct < answer.rows * 0.9 || by.col !== undefined))
  return (
    <div className="@container">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <p className="text-4xl font-semibold tracking-tight">{show(answer.total)}</p>
          {answer.first && <p className="mt-1 text-sm text-muted-foreground">{answer.first === answer.last ? keyText(answer.first, true) : tr('common.a-to-b', { a: keyText(answer.first, true), b: keyText(answer.last!, true) })}</p>}
        </div>
        {measures.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-9 items-center gap-1.5 rounded-full bg-foreground/[0.06] px-3.5 text-sm font-medium hover:bg-foreground/10">
              {by.label} <ChevronDown className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {measures.map((x, i) => (
                <MenuItem key={x.label} onClick={() => setChosen(i)}>
                  <span className="flex w-4">{x === by && <Check />}</span> {x.label}
                </MenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="grid gap-4 @3xl:grid-cols-2 @6xl:grid-cols-3">
        {answer.series.length > 1 && (
          <Card title={tr('common.history')} className="col-span-full">
            <Bars tall items={answer.series.map((s) => ({ label: keyText(s.key), full: keyText(s.key, true), n: s.n }))} show={show} onPick={(i) => onSpan(answer.series[i].key)} />
          </Card>
        )}
        {tops.map((t) => {
          const c = columns[t.col], top = Math.max(...t.items.map((x) => x.n), 0) || 1
          return (
            <Card key={t.col} title={c.name}>
              <ul className="grid gap-3">
                {t.items.slice(0, 8).map((x) => {
                  const who = c.type === 'person' || c.type === 'org' ? whoIn(doc, info, t.col, x.value, names) : ''
                  return (
                    <li key={x.value} className="text-sm">
                      <div className="flex items-center gap-2">
                        {who && (
                          <button aria-label={tr('tableView.open-value', { value: x.value })} onClick={() => clickThing(who, false)}>
                            <ThingIcon id={who} size={22} />
                          </button>
                        )}
                        <button className="min-w-0 flex-1 truncate text-left hover:underline" title={x.value} onClick={() => onFilter({ col: t.col, value: x.value })}>
                          {x.value}
                        </button>
                        <span className="font-medium tabular-nums">{show(x.n)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/[0.06]">
                        <div className={cn('h-full rounded-full', BAR)} style={{ width: `${Math.max(0, (x.n / top) * 100)}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
              {t.distinct > 8 && <p className="mt-3 text-xs text-muted-foreground">{tr('tableView.n-distinct', { distinct: t.distinct.toLocaleString(locale) })}</p>}
            </Card>
          )
        })}
        {answer.weekdays && (
          <Card title={tr('tableView.weekdays')}>
            <Bars items={answer.weekdays.map((n, i) => ({ label: DAYS[i], full: DAYS[i], n }))} show={show} />
          </Card>
        )}
        {answer.hours && (
          <Card title={tr('common.time')}>
            <Bars items={answer.hours.map((n, i) => ({ label: String(i), full: tr('tableView.hour-range', { i, x: i + 1 }), n }))} show={show} />
          </Card>
        )}
      </div>
    </div>
  )
}

/** Columns from zero; what is under the pointer stands above them. */
function Bars({ items, show, onPick, tall }: { items: { label: string; full: string; n: number }[]; show: (n: number) => string; onPick?: (i: number) => void; tall?: boolean }) {
  const [hover, setHover] = useState(-1)
  const max = Math.max(...items.map((i) => i.n), 0) || 1, best = items.findIndex((i) => i.n === max), at = items[hover] ? hover : Math.max(0, best)
  const { compact } = useApp()
  const every = Math.ceil(items.length / (!tall ? 7 : compact ? 5 : 12))
  return (
    <div onPointerLeave={() => setHover(-1)}>
      <p className="mb-2 text-xs text-muted-foreground tabular-nums">
        <span className="font-medium text-foreground">{items[at].full}</span> · {show(items[at].n)}
      </p>
      <div className={cn('flex items-end border-b border-foreground/15', tall ? 'h-44' : 'h-28', items.length > 40 ? 'gap-px' : 'gap-0.5')}>
        {items.map((x, i) => (
          <button key={i} disabled={!onPick} aria-label={`${x.full}: ${show(x.n)}`} className="flex h-full min-w-0 flex-1 items-end justify-center" onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => onPick?.(i)}>
            <span className={cn('w-full max-w-10 rounded-t-[4px] transition-opacity', BAR, hover >= 0 && hover !== i && 'opacity-40')} style={{ height: x.n > 0 ? `${Math.max(1.5, (x.n / max) * 100)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex h-4 text-2xs text-muted-foreground tabular-nums">
        {items.map((x, i) => (
          <span key={i} className="relative min-w-0 flex-1">
            {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{x.label}</span>}
          </span>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- rows

/** a cell that is being changed */
type Cell = { i: number; col: number }
const HIGH = 36, PAGE = 100
function Rows({ m, table, info, filters, span, setColumn, setHeader, onChanged, onMark }: { m: Media; onChanged: () => void; onMark: NonNullable<TextEditorProps['onMark']>; table: OpenTable; info: TableInfo; filters: Filter[]; span: string; setColumn: (i: number, p: Partial<Column>) => void; setHeader: (on: boolean) => void }) {
  const { columns } = info
  const [sort, setSort] = useState<{ col: number; desc: boolean }>()
  const [total, setTotal] = useState(info.rows)
  const [got, setGot] = useState<{ key: string; table?: OpenTable; sep: string; pages: Map<number, TableRow[]> }>({ key: '', sep: ',', pages: new Map() })
  const [cell, setCell] = useState<Cell | null>(null), read = useReadOnly(), edits = !!m.props.written && !read
  const [first, setFirst] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const date = columns.findIndex((c) => c.type === 'date')
  const how = useMemo(() => ({ columns, filters, span: span || undefined, date: date < 0 ? undefined : date, sort }), [columns, filters, span, date, sort])
  const key = JSON.stringify(how), same = got.key === key && got.table === table
  // what was there stays until the changed table was read
  const pages = got.key === key ? got.pages : new Map<number, TableRow[]>()
  useEffect(() => {
    // the whole page scrolls, not the table in it
    const scroller = box.current!.closest('[data-doc-scroll]')!
    const read = () => setFirst(Math.max(0, Math.floor((scroller.getBoundingClientRect().top - box.current!.getBoundingClientRect().top) / HIGH / 20) * 20))
    scroller.addEventListener('scroll', read, { passive: true })
    return () => scroller.removeEventListener('scroll', read)
  }, [])
  const from = Math.max(0, first - 20), to = Math.min(total, first + 80)
  const need = [Math.floor(from / PAGE), Math.floor(Math.max(from, to - 1) / PAGE)].filter((p, i, a) => a.indexOf(p) === i && !(same && pages.has(p))).join()
  useEffect(() => {
    if (!need) return
    let on = true
    for (const p of need.split(',').map(Number))
      void table.rows({ ...how, from: p * PAGE, to: (p + 1) * PAGE }).then((r) => {
        if (!on) return
        setTotal(r.total)
        setGot((g) => ({ key, table, sep: r.sep, pages: new Map([...(g.key === key && g.table === table ? g.pages : []), [p, r.rows]]) }))
      })
    return () => {
      on = false
    }
  }, [need, key, table, how])
  const rowAt = (i: number) => pages.get(Math.floor(i / PAGE))?.[i % PAGE]
  const save = async (at: Cell, value: string) => {
    const row = rowAt(at.i), was = row?.cells[at.col] ?? ''
    if (!row || value === withoutMarks(was)) return
    onChanged()
    // the comments of a cell stay with it
    await writeCell(m.id, row, got.sep, at.col, value + (was.match(MARK) ?? []).join(''))
  }
  const comment = async (at: Cell, value: string, box: DOMRect) => {
    const row = rowAt(at.i), mark = newMark()
    setCell(null)
    if (row && (await writeCell(m.id, row, got.sep, at.col, value + (row.cells[at.col].match(MARK) ?? []).join('') + markText(mark)))) onMark(mark, box, true)
  }
  const grid = { gridTemplateColumns: `3rem ${columns.map((c) => (isNumber(c) || c.type === 'date' || c.type === 'yesno' ? 'minmax(9rem,0.7fr)' : 'minmax(12rem,1.4fr)')).join(' ')}` }
  return (
    <div ref={box} className="w-max min-w-full rounded-2xl bg-card text-sm shadow-xs ring-1 ring-foreground/[0.07]">
      <div className="sticky top-13 z-5 grid rounded-t-2xl border-b bg-card" style={grid}>
        <span className="border-r border-border/60" />
        {columns.map((c, i) => (
          <DropdownMenu key={i}>
            <DropdownMenuTrigger className="flex min-w-0 items-center gap-1.5 px-3 py-2 text-left hover:bg-muted/60">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{c.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{[typeLabel(c), c.unit].filter(Boolean).join(' · ')}</span>
              </span>
              {sort?.col === i ? sort.desc ? <ArrowDown className="size-4" /> : <ArrowUp className="size-4" /> : <ChevronDown className="size-4 text-muted-foreground" />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <MenuItem onClick={() => setSort({ col: i, desc: false })}>
                <ArrowUp /> {tr('common.ascending')}
              </MenuItem>
              <MenuItem onClick={() => setSort({ col: i, desc: true })}>
                <ArrowDown /> {tr('common.descending')}
              </MenuItem>
              <MenuSeparator />
              <MenuGroup>
                <MenuLabel>{tr('common.type')}</MenuLabel>
                {TYPES.map((t) => (
                  <MenuItem key={t.type} onClick={() => setColumn(i, { type: t.type, meter: undefined })}>
                    <span className="flex w-4">{c.type === t.type && <Check />}</span> {t.label}
                  </MenuItem>
                ))}
              </MenuGroup>
              <MenuSeparator />
              {c.type === 'number' && (
                <MenuCheckboxItem checked={!!c.meter} onCheckedChange={(meter) => setColumn(i, { meter: meter || undefined })}>
                  {tr('tableView.meter')}
                </MenuCheckboxItem>
              )}
              <MenuCheckboxItem checked={info.header} onCheckedChange={setHeader}>
                {tr('tableView.first-row-names')}
              </MenuCheckboxItem>
              <MenuHelp id="tables" />
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
      </div>
      <div className="relative" style={{ height: total * HIGH }}>
        {Array.from({ length: Math.max(0, to - from) }, (_, n) => from + n).map((i) => {
          const row = rowAt(i)
          return (
            <div key={i} data-table-row className="absolute inset-x-0 grid border-b border-border/60 hover:bg-foreground/2" style={{ ...grid, top: i * HIGH, height: HIGH }}>
              <span className="flex items-center justify-end border-r border-border/60 px-2 text-xs text-muted-foreground/70 tabular-nums">{row && (row.n + 1).toLocaleString(locale)}</span>
              {row &&
                columns.map((c, j) => {
                  const raw = row.cells[j] ?? '', value = withoutMarks(raw), marks = raw === value ? [] : [...raw.matchAll(MARK)].map((x) => x[1])
                  if (cell?.i === i && cell.col === j)
                    return (
                      <CellInput
                        key={j}
                        start={value}
                        right={isNumber(c)}
                        onDone={(v, step) => {
                          if (v !== null) void save(cell, v)
                          const next = step === 'down' ? { i: i + 1, col: j } : step === 'next' ? (j + 1 < columns.length ? { i, col: j + 1 } : { i: i + 1, col: 0 }) : step === 'back' && j > 0 ? { i, col: j - 1 } : null
                          setCell((now) => (now === cell ? (next && next.i < total ? next : null) : now))
                        }}
                        onComment={(v, box) => void comment(cell, v, box)}
                      />
                    )
                  return (
                    <div key={j} className={cn('flex min-w-0 items-center gap-1 px-3 select-text', isNumber(c) && 'justify-end tabular-nums', c.type === 'skip' && 'text-muted-foreground/60', edits && 'cursor-text')} title={value} onClick={(e) => edits && !(e.target as HTMLElement).closest('a,button') && !getSelection()?.toString() && setCell({ i, col: j })}>
                      {c.type === 'link' && /^https?:/.test(value) ? (
                        <a className="text-link truncate" href={value} target="_blank" rel="noreferrer">
                          {value}
                        </a>
                      ) : (
                        <span className="truncate">{value}</span>
                      )}
                      {marks.map((x) => (
                        <button key={x} className="shrink-0 text-comment" title={tr('common.note')} aria-label={tr('common.note')} onClick={(e) => onMark(x, e.currentTarget.getBoundingClientRect(), false)}>
                          <MessageCircle filled className="size-4" />
                        </button>
                      ))}
                    </div>
                  )
                })}
            </div>
          )
        })}
      </div>
      {edits && !filters.length && !span && (
        <button className="sticky left-0 flex items-center gap-2 px-3 py-2.5 text-sm font-medium" onClick={() => (onChanged(), void addRow(m.id, got.sep, columns.length))}>
          <Plus className="size-4" /> {tr('tableView.row-add')}
        </button>
      )}
    </div>
  )
}

/** One cell to write in: Return goes down, Tab to the next one, Escape leaves it as it was. */
function CellInput({ start, right, onDone, onComment }: { start: string; right: boolean; onDone: (value: string | null, step?: 'down' | 'next' | 'back') => void; onComment: (value: string, box: DOMRect) => void }) {
  const [value, setValue] = useState(start), done = useRef(false)
  const end = (v: string | null, step?: 'down' | 'next' | 'back') => {
    if (done.current) return
    done.current = true
    onDone(v, step)
  }
  return (
    <span className="relative z-1 flex bg-background ring-2 ring-blue-500">
      <input
        autoFocus
        aria-label={tr('tableView.cell')}
        className={cn('min-w-0 flex-1 bg-transparent px-3 outline-none', right && 'text-right tabular-nums')}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => end(value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') (e.preventDefault(), end(null))
          else if (e.key === 'Enter') (e.preventDefault(), end(value, 'down'))
          else if (e.key === 'Tab') (e.preventDefault(), end(value, e.shiftKey ? 'back' : 'next'))
        }}
      />
      <button className="flex w-8 shrink-0 items-center justify-center text-comment" title={tr('notes.add')} aria-label={tr('notes.add')} onPointerDown={(e) => e.preventDefault()} onClick={(e) => ((done.current = true), onComment(value, e.currentTarget.getBoundingClientRect()))}>
        <AddComment className="size-4.5" />
      </button>
    </span>
  )
}
