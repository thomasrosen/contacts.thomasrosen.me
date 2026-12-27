import { locale, tr } from '../i18n'
import type { Column, ColumnType, TableInfo } from './media'
import { unzipText } from './unzip'
import { decode, withoutMarks } from './writtenText'

/*
 * Tables from files (CSV, TSV, Excel, JSON lists): reading them, finding out what their columns
 * are, and counting. Nothing of the rows is stored anywhere but in the file; a listening history
 * can have hundreds of thousands. Runs in a worker (table.worker.ts), so the page stays smooth.
 */

// ---------------------------------------------------------------- reading

const quote = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
const toTsv = (rows: string[][]) => rows.map((r) => r.map(quote).join('\t')).join('\n')

const xmlText = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e] ?? all)))
const texts = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => xmlText(m[1])).join('')
/** Excel counts days since 1900 (with a leap day that never was). */
const excelDate = (n: number) => {
  const iso = new Date(Math.round((n - 25569) * 86_400_000)).toISOString()
  return n < 1 ? iso.slice(11, 19) : n % 1 ? iso.slice(0, 19) : iso.slice(0, 10)
}
/** The first sheet of an Excel file. Its dates are plain numbers there, only their style says so. */
async function readXlsx(file: Blob): Promise<string[][]> {
  const files = new Map((await unzipText(file, '.xml')).map((f) => [f.name.replace(/^\//, ''), f.text]))
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]))
  const styles = files.get('xl/styles.xml') ?? ''
  const own = new Map([...styles.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [m[1], m[2]]))
  const isDate = (id: string) => (Number(id) >= 14 && Number(id) <= 22) || (Number(id) >= 45 && Number(id) <= 47) || /[dmyhs]/i.test((own.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))
  const dates = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? '').matchAll(/<xf [^>]*numFmtId="(\d+)"/g)].map((m) => isDate(m[1]))
  const name = [...files.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0]
  const rows: string[][] = []
  for (const [, row] of (files.get(name) ?? '').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = []
    for (const [, attrs, body = ''] of row.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = [.../r="([A-Z]+)/.exec(attrs)![1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
      const type = /t="(\w+)"/.exec(attrs)?.[1], style = Number(/s="(\d+)"/.exec(attrs)?.[1] ?? 0), v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ''
      while (cells.length < at) cells.push('')
      cells[at] = type === 's' ? (shared[Number(v)] ?? '') : type === 'inlineStr' ? texts(body) : type === 'b' ? (v === '1' ? 'ja' : 'nein') : type === 'str' ? xmlText(v) : v && dates[style] ? excelDate(Number(v)) : v
    }
    rows.push(cells)
  }
  return rows
}

/** A list of objects, like Spotify's history: every key a column. */
export function jsonRows(data: unknown): string[][] | null {
  const list = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object') : null
  if (!Array.isArray(list) || !list.length || typeof list[0] !== 'object') return null
  const names = new Set<string>()
  for (const o of list) for (const k of Object.keys((o as object) ?? {})) names.add(k)
  const show = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  return [[...names], ...list.map((o) => [...names].map((k) => show((o as Record<string, unknown>)?.[k])))]
}

/** The file as delimited text. */
export async function tableText(file: Blob, name: string): Promise<string> {
  if (/\.xlsx$/i.test(name) || /spreadsheetml/.test(file.type)) return toTsv(await readXlsx(file))
  const text = decode(new Uint8Array(await file.arrayBuffer())).replace(/^\uFEFF/, '')
  if (/\.json$/i.test(name)) {
    const rows = jsonRows(JSON.parse(text))
    if (!rows) throw new Error(tr('tableView.no-list'))
    return toTsv(rows)
  }
  return text
}

/** The cells of the line that begins at `at`; `end` gives where the next one begins. */
export function cellsAt(text: string, at: number, sep: string, end?: { at: number }): string[] {
  const out: string[] = []
  let i = at
  const n = text.length
  for (;;) {
    let cell = ''
    if (text[i] === '"') {
      let from = i + 1
      for (;;) {
        const q = text.indexOf('"', from)
        if (q < 0) {
          cell += text.slice(from)
          i = n
          break
        }
        cell += text.slice(from, q)
        if (text[q + 1] === '"') {
          cell += '"'
          from = q + 2
          continue
        }
        i = q + 1
        break
      }
      // something behind the closing quote belongs to it too
      const from2 = i
      while (i < n && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++
      cell += text.slice(from2, i)
    } else {
      const from = i
      while (i < n && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++
      cell = text.slice(from, i)
    }
    out.push(cell)
    if (text[i] === sep) {
      i++
      continue
    }
    if (text[i] === '\r') i++
    if (text[i] === '\n') i++
    if (end) end.at = i
    return out
  }
}

/** Where a cell of the line at `at` stands in the text; what a line has too few is added at its end (`before`). */
export function cellRange(text: string, at: number, sep: string, col: number): { from: number; to: number; before: string } {
  let i = at
  for (let c = 0; ; c++) {
    const from = i
    if (text[i] === '"') {
      let q = text.indexOf('"', i + 1)
      while (q >= 0 && text[q + 1] === '"') q = text.indexOf('"', q + 2)
      i = q < 0 ? text.length : q + 1
    }
    while (i < text.length && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++
    if (c === col) return { from, to: i, before: '' }
    if (text[i] !== sep) return { from: i, to: i, before: sep.repeat(col - c) }
    i++
  }
}
/** A cell as it has to be written between others. */
export const cellText = (value: string, sep: string) => (/["\n\r]/.test(value) || value.includes(sep) || /^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

/** The character between the cells: the one that cuts most lines into the same number of them. */
export function separatorOf(text: string): string {
  let best = ',', score = 0
  for (const sep of [',', ';', '\t', '|']) {
    const counts: number[] = [], end = { at: 0 }
    while (end.at < text.length && counts.length < 40) counts.push(cellsAt(text, end.at, sep, end).length)
    const usual = most(counts.filter((c) => c > 1))
    if (!usual) continue
    const s = (counts.filter((c) => c === usual).length / counts.length) * (1 + usual / 100)
    if (s > score) [best, score] = [sep, s]
  }
  return best
}
function most(list: number[]): number {
  const n = new Map<number, number>()
  for (const x of list) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0
}

/** A table whose cells are only cut out of the text when they are needed. */
export class Table {
  text: string
  sep: string
  /** where each line begins, without empty ones and without what stands above the table */
  starts: Uint32Array
  width: number
  header: boolean
  /** there are comments in it */
  marked: boolean
  private kept = new Map<number, Coded>()
  constructor(text: string, header?: boolean) {
    this.text = text
    this.sep = separatorOf(text)
    this.marked = /%\{c\||<!--/.test(text)
    const starts: number[] = [], widths: number[] = [], end = { at: 0 }
    const { sep } = this
    const quoted = text.includes('"')
    while (end.at < text.length) {
      const at = end.at
      if (quoted || starts.length < 200) {
        const cells = cellsAt(text, at, sep, end)
        if (cells.length === 1 && !cells[0].trim()) continue
        if (starts.length < 200) widths.push(cells.length)
      } else {
        const nl = text.indexOf('\n', at)
        end.at = nl < 0 ? text.length : nl + 1
        if (end.at - at <= 2 && !text.slice(at, end.at).trim()) continue
      }
      starts.push(at)
    }
    this.width = most(widths) || 1
    // banks write a few lines about the account above the table
    const above = this.width > 1 ? Math.max(0, widths.findIndex((w) => w === this.width)) : 0
    this.starts = Uint32Array.from(above ? starts.slice(above) : starts)
    this.header = header ?? this.looksLikeHeader()
  }
  private looksLikeHeader() {
    if (!this.starts.length) return false
    const first = this.line(0).map((c) => c.trim())
    return first.some(Boolean) && first.every((c) => !c || (readDate(c) === null && readNumber(c, false) === null)) && new Set(first).size === first.length
  }
  private line = (i: number) => cellsAt(this.text, this.starts[i], this.sep)
  get rows() {
    return Math.max(0, this.starts.length - (this.header ? 1 : 0))
  }
  row(i: number): string[] {
    const cells = this.raw(i)
    return this.marked ? cells.map((c) => withoutMarks(c)) : cells
  }
  /** With the signs of comments that stand in the cells. */
  raw(i: number): string[] {
    const cells = this.line(i + (this.header ? 1 : 0))
    while (cells.length < this.width) cells.push('')
    return cells
  }
  /** Where a row begins in the text. */
  at = (i: number) => this.starts[i + (this.header ? 1 : 0)]
  names(): string[] {
    const first = this.header && this.starts.length ? this.line(0).map((c) => c.trim()) : []
    return Array.from({ length: this.width }, (_, i) => first[i] || tr('tableView.column-n', { x: i + 1 }))
  }
  setHeader(on: boolean) {
    if (on === this.header) return
    this.header = on
    this.kept.clear()
  }
  /** A whole column: every different value once, and which one each row has. */
  column(c: number): Coded {
    let k = this.kept.get(c)
    if (!k) {
      const values: string[] = [], known = new Map<string, number>(), codes = new Int32Array(this.rows)
      for (let i = 0; i < codes.length; i++) {
        const v = (this.row(i)[c] ?? '').trim()
        let code = known.get(v)
        if (code === undefined) {
          code = values.length
          known.set(v, code)
          values.push(v)
        }
        codes[i] = code
      }
      this.kept.set(c, (k = { values, codes }))
    }
    return k
  }
}
export type Coded = { values: string[]; codes: Int32Array }

// ---------------------------------------------------------------- values

const NUMBER = /^([€$£]|EUR|CHF)?\s*([+\-−]?)\s*(\d[\d.,'’\s]*|[.,]\d+)\s*([^\d\s.,'’][^\d]{0,11})?$/
/** "1.234,50 €" → 1234.5 and "€". */
export function readNumber(s: string, comma: boolean): { n: number; unit: string } | null {
  const m = NUMBER.exec(s.trim())
  if (!m) return null
  let d = m[3].replace(/['’\s]/g, '')
  const dot = d.lastIndexOf('.'), com = d.lastIndexOf(',')
  // both: the last one is where the fraction begins
  const by = dot >= 0 && com >= 0 ? (com > dot ? ',' : '.') : comma ? ',' : '.'
  d = d.split(by === ',' ? '.' : ',').join('')
  if (d.indexOf(by) !== d.lastIndexOf(by)) return null
  const n = Number(d.replace(by, '.'))
  return Number.isFinite(n) ? { n: m[2] && m[2] !== '+' ? -n : n, unit: (m[1] ?? m[4] ?? '').trim() } : null
}
/** Whether a column writes fractions with a comma. `sep`: a file with semicolons comes from a country that does. */
export function usesComma(values: string[], sep: string): boolean {
  let yes = 0, no = 0
  for (const v of values) {
    const d = NUMBER.exec(v.trim())?.[3].trim()
    if (!d) continue
    const dot = d.lastIndexOf('.'), com = d.lastIndexOf(',')
    if (dot < 0 && com < 0) continue
    const by = Math.max(dot, com), three = d.length - by - 1 === 3 && by <= 3
    if (dot >= 0 && com >= 0) com > dot ? yes++ : no++
    else if (!three) com >= 0 ? yes++ : no++
  }
  return yes === no ? sep === ';' : yes > no
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, mär: 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 }
/** A moment as the clock there showed it, as if that was UTC (so that a day stays a day). `day`: no time was given. */
export type When = { at: number; day: boolean }
const year = (y: string) => (y.length === 2 ? Number(y) + (Number(y) > 69 ? 1900 : 2000) : Number(y))
function when(y: number, m: number, d: number, time: string): When | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 2200) return null
  const t = /(\d{1,2}):(\d\d)(?::(\d\d))?(?:[.,]\d+)?\s*([ap]m)?/i.exec(time)
  if (!t) return { at: Date.UTC(y, m - 1, d), day: true }
  const h = (Number(t[1]) % (t[4] ? 12 : 24)) + (/pm/i.test(t[4] ?? '') ? 12 : 0)
  const at = Date.UTC(y, m - 1, d, h, Number(t[2]), Number(t[3] ?? 0))
  const zone = /(?:Z|UTC|GMT|([+-]\d\d):?(\d\d))\s*$/.exec(time)
  if (!zone) return { at, day: false }
  // said in another time zone: what the clock here showed then
  const real = at - (zone[1] ? (Number(zone[1]) * 60 + Math.sign(Number(zone[1] + '1')) * Number(zone[2])) * 60_000 : 0)
  return { at: real - new Date(real).getTimezoneOffset() * 60_000, day: false }
}
/** Dates as programs write them; `order` for those that could be read two ways ("3/4/21"). */
export function readDate(s: string, order: 'dmy' | 'mdy' = 'dmy'): When | null {
  const v = s.trim()
  if (v.length < 6 || v.length > 40 || !/\d/.test(v)) return null
  let m = /^(\d{4})-(\d\d)(?:-(\d\d)(?:[T ](.+))?)?$/.exec(v)
  if (m) return when(Number(m[1]), Number(m[2]), Number(m[3] ?? 1), m[4] ?? '')
  m = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d\d)(?:,?\s+(.+))?$/.exec(v)
  if (m) {
    const swap = m[2] === '/' && order === 'mdy'
    return when(year(m[4]), Number(swap ? m[1] : m[3]), Number(swap ? m[3] : m[1]), m[5] ?? '')
  }
  m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(.+))?$/.exec(v)
  if (m) return when(Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? '')
  m = /^(\d{1,2})[./](\d{4})$/.exec(v)
  if (m) return when(Number(m[2]), Number(m[1]), 1, '')
  // "04 Mar 2021, 13:45", "4. März 2021", "Mar 4, 2021 1:45 pm"
  m = /^(?:\p{L}{2,10}\.?,?\s+)?(\d{1,2})\.?\s+(\p{L}{3,9})\.?,?\s+(\d{4})(?:,?\s+(.+))?$/u.exec(v)
  if (m) return when(Number(m[3]), MONTHS[m[2].slice(0, 3).toLowerCase()] ?? 0, Number(m[1]), m[4] ?? '')
  m = /^(?:\p{L}{2,10}\.?,?\s+)?(\p{L}{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(.+))?$/u.exec(v)
  if (m) return when(Number(m[3]), MONTHS[m[1].slice(0, 3).toLowerCase()] ?? 0, Number(m[2]), m[4] ?? '')
  return null
}
/** Which part of "3/4/21" is the day: told by one above 12, else by the dates being in order. */
function orderOf(values: string[]): 'dmy' | 'mdy' {
  const parts = values.flatMap((v) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d\d)/.exec(v.trim())
    return m ? [[Number(m[1]), Number(m[2])]] : []
  })
  if (parts.some(([a]) => a > 12)) return 'dmy'
  if (parts.some(([, b]) => b > 12)) return 'mdy'
  const jumps = (order: 'dmy' | 'mdy') => {
    const at = values.flatMap((v) => readDate(v, order)?.at ?? [])
    return at.slice(1).reduce((n, x, i) => n + Math.abs(x - at[i]), 0)
  }
  return parts.length > 2 && jumps('mdy') < jumps('dmy') ? 'mdy' : 'dmy'
}

const UNITS: Record<string, number> = { ms: 0.001, s: 1, sek: 1, sec: 1, min: 60, h: 3600, std: 3600 }
/** Seconds: "1:02:03", "3:45" (minutes), "2 h 10 min", or a number of `unit`. */
export function readDuration(s: string, unit = ''): number | null {
  const v = s.trim()
  const clock = /^(?:(\d+):)?(\d{1,3}):(\d\d)(?:[.,]\d+)?$/.exec(v)
  if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
  if (unit && UNITS[unit]) {
    const n = readNumber(v, false)
    return n && n.n * UNITS[unit]
  }
  const parts = [...v.matchAll(/(\d+(?:[.,]\d+)?)\s*(ms|sek|sec|min|std|h|s)\b\.?/gi)]
  if (!parts.length || v.replace(/(\d+(?:[.,]\d+)?)\s*(ms|sek|sec|min|std|h|s)\b\.?/gi, '').trim()) return null
  return parts.reduce((n, [, x, u]) => n + Number(x.replace(',', '.')) * UNITS[u.toLowerCase()], 0)
}

const YES = new Set(['ja', 'yes', 'true', 'wahr', 'x']), NO = new Set(['nein', 'no', 'false', 'falsch'])

// ---------------------------------------------------------------- what a column is

const unitOfName = (name: string) => /[([]\s*([^)\]]{1,8})\s*[)\]]\s*$/.exec(name)?.[1].trim() ?? ''
/** ms_played, "Duration (ms)", "Minuten" */
function timeUnit(name: string) {
  const n = name.toLowerCase()
  if (!/dur|dauer|played|länge|length|zeit|time|minut|sekund|second|stund|hour|milli/.test(n)) return ''
  if (/\bms\b|_ms|ms_|milli/.test(n)) return 'ms'
  if (/sekund|second|\bsec\b|\(s\)/.test(n)) return 's'
  if (/minut|\bmin\b/.test(n)) return 'min'
  return /stund|hour|\(h\)/.test(n) ? 'h' : ''
}

/** What a column probably is, from its name and up to a few hundred different values of it. */
export function guessColumn(name: string, values: string[], sep: string): Column {
  const full = values.filter((v) => v && !/^(-|–|n\/a|null)$/i.test(v)).slice(0, 400)
  const col = (type: ColumnType, more: Partial<Column> = {}): Column => ({ name, type, ...more })
  if (!full.length) return col('skip')
  const share = (f: (v: string) => unknown) => full.filter((v) => f(v) !== null && f(v) !== false).length / full.length
  if (share((v) => YES.has(v.toLowerCase()) || NO.has(v.toLowerCase())) === 1) return col('yesno')
  if (share((v) => /^https?:\/\/\S+$/.test(v)) > 0.9) return col('link')
  if (share((v) => /^[0-9a-f-]{24,}$/i.test(v) && /\d/.test(v)) > 0.95) return col('skip')
  const order = orderOf(full)
  if (share((v) => readDate(v, order)) > 0.9) return col('date', order === 'mdy' ? { order } : {})
  if (/^(jahr|year)$/i.test(name.trim()) && share((v) => /^(1[5-9]|20)\d\d$/.test(v)) > 0.9) return col('date')
  if (share((v) => readDuration(v)) > 0.9) return col('duration')
  const comma = usesComma(full, sep)
  if (share((v) => readNumber(v, comma)) > 0.9) {
    // numbers nobody adds up
    if (/(^|[\s_-])(id|nr|nummer|plz|zip|iban|konto\w*)$/i.test(name) || full.some((v) => /^0\d/.test(v))) return col('text')
    const time = timeUnit(name)
    if (time) return col('duration', { unit: time })
    const units = new Set(full.map((v) => readNumber(v, comma)?.unit ?? ''))
    const unit = (units.size === 1 ? [...units][0] : '') || unitOfName(name)
    const meter = /zähler\s?stand|zaehlerstand|\bstand\b|meter reading|odometer|kilometerstand/i.test(name)
    return col('number', { ...(unit ? { unit } : {}), ...(comma ? { comma } : {}), ...(meter ? { meter } : {}) })
  }
  return col('text')
}

/** Reads a table for the first time. `values`: what stands in its text columns, to find names among them. */
export function describe(t: Table): { info: TableInfo; values: string[][] } {
  // from all over the table: the beginning alone can be unusual
  const step = Math.max(1, Math.floor(t.rows / 1500)), seen: Map<string, number>[] = Array.from({ length: t.width }, () => new Map())
  for (let i = 0; i < t.rows; i += step) t.row(i).forEach((v, c) => c < t.width && seen[c].set(v.trim(), (seen[c].get(v.trim()) ?? 0) + 1))
  const usual = seen.map((m) => [...m.keys()])
  const columns = t.names().map((name, c) => guessColumn(name, usual[c], t.sep))
  const sample = Array.from({ length: Math.min(8, t.rows) }, (_, i) => t.row(i).slice(0, 12).map((v) => v.slice(0, 80)))
  const values = columns.map((c, i) => (c.type === 'text' ? [...seen[i]].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([v]) => v).filter(Boolean) : []))
  return { info: { header: t.header, columns, rows: t.rows, sample }, values }
}

// ---------------------------------------------------------------- counting

export type Filter = { col: number; value: string }
export type Agg = 'count' | 'sum' | 'avg'
export type Bucket = 'year' | 'month' | 'day'
export type Ask = {
  columns: Column[]
  date?: number
  /** what is added up; without: how many rows */
  measure?: number
  agg: Agg
  filters: Filter[]
  /** only this year, month or day ("2021", "2021-03") */
  span?: string
  /** columns whose most frequent values are wanted */
  tops: number[]
}
export type Top = { col: number; distinct: number; items: { value: string; n: number }[] }
export type Answer = {
  rows: number
  total: number
  first?: string
  last?: string
  bucket: Bucket
  series: { key: string; n: number }[]
  tops: Top[]
  /** Monday first; only when there are dates with a day */
  weekdays?: number[]
  hours?: number[]
}

export class Counter {
  private t: Table
  private dates = new Map<string, { at: Float64Array; times: boolean }>()
  private numbers = new Map<string, Float64Array>()
  constructor(t: Table) {
    this.t = t
  }
  private key = (c: number, col: Column) => [c, col.type, col.order, col.comma, col.unit, this.t.header].join('|')
  dateColumn(c: number, col: Column) {
    const key = this.key(c, col)
    let d = this.dates.get(key)
    if (!d) {
      const { values, codes } = this.t.column(c)
      let times = false
      const read = values.map((v) => {
        const w = /^\d{4}$/.test(v) ? when(Number(v), 1, 1, '') : readDate(v, col.order)
        if (w && !w.day) times = true
        return w ? w.at : NaN
      })
      d = { at: Float64Array.from(codes, (x) => read[x]), times }
      this.dates.set(key, d)
    }
    return d
  }
  numberColumn(c: number, col: Column) {
    const key = this.key(c, col)
    let n = this.numbers.get(key)
    if (!n) {
      const { values, codes } = this.t.column(c)
      const read = values.map((v) => (col.type === 'duration' ? readDuration(v, col.unit) : readNumber(v, !!col.comma)?.n) ?? NaN)
      n = Float64Array.from(codes, (x) => read[x])
      this.numbers.set(key, n)
    }
    return n
  }
  /** The rows the filters leave. */
  private rowsOf(columns: Column[], filters: Filter[], date?: number, span?: string): number[] {
    const tests = filters.map(({ col, value }) => {
      const { values, codes } = this.t.column(col), code = values.indexOf(value)
      return (i: number) => codes[i] === code
    })
    if (span && date !== undefined) {
      const { at } = this.dateColumn(date, columns[date]), [y, m, d] = span.split('-').map(Number)
      const from = Date.UTC(y, (m || 1) - 1, d || 1), to = d ? from + 86_400_000 : m ? Date.UTC(y, m, 1) : Date.UTC(y + 1, 0, 1)
      tests.push((i) => at[i] >= from && at[i] < to)
    }
    const out: number[] = []
    for (let i = 0; i < this.t.rows; i++) if (tests.every((f) => f(i))) out.push(i)
    return out
  }
  /** A meter: by how much it went up since the reading before, each meter of its own. */
  private gains(rows: number[], n: Float64Array, columns: Column[], date: number) {
    const { at } = this.dateColumn(date, columns[date])
    const kinds = columns.flatMap((c, i) => (c.type === 'text' && this.t.column(i).values.length <= 20 ? [this.t.column(i).codes] : []))
    const last = new Map<string, number>(), out = new Map<number, number>()
    for (const i of [...rows].sort((a, b) => at[a] - at[b])) {
      if (Number.isNaN(n[i]) || Number.isNaN(at[i])) continue
      const which = kinds.map((k) => k[i]).join('|'), was = last.get(which)
      // it starts again when the meter was changed
      out.set(i, was === undefined ? NaN : Math.max(0, n[i] - was))
      last.set(which, n[i])
    }
    return out
  }

  ask(q: Ask): Answer {
    const { columns, date } = q
    const rows = this.rowsOf(columns, q.filters, date, q.span)
    const num = q.agg !== 'count' && q.measure !== undefined ? this.numberColumn(q.measure, columns[q.measure]) : undefined
    const gain = num && columns[q.measure!].meter && date !== undefined ? this.gains(rows, num, columns, date) : undefined
    const valueOf = (i: number) => (gain ? (gain.get(i) ?? NaN) : num ? num[i] : 1)
    // [sum, how many]
    const add = <K>(m: Map<K, [number, number]>, k: K, v: number) => {
      const x = m.get(k)
      if (x) {
        x[0] += v
        x[1]++
      } else m.set(k, [v, 1])
    }
    const done = ([sum, n]: [number, number]) => (q.agg === 'avg' ? sum / n : sum)

    const total: [number, number] = [0, 0]
    for (const i of rows) {
      const v = valueOf(i)
      if (Number.isNaN(v)) continue
      total[0] += v
      total[1]++
    }
    const out: Answer = { rows: rows.length, total: total[1] ? done(total) : 0, bucket: 'year', series: [], tops: [] }

    if (date !== undefined) {
      const { at, times } = this.dateColumn(date, columns[date])
      let min = Infinity, max = -Infinity
      const days = new Set<number>()
      for (const i of rows) {
        if (Number.isNaN(at[i])) continue
        min = Math.min(min, at[i])
        max = Math.max(max, at[i])
        if (days.size < 800) days.add(Math.floor(at[i] / 86_400_000))
      }
      if (max >= min) {
        const iso = (x: number) => new Date(x).toISOString()
        out.first = iso(min).slice(0, 10)
        out.last = iso(max).slice(0, 10)
        const span = (max - min) / 86_400_000
        // one reading a year says nothing about months
        const bucket: Bucket = (out.bucket = span <= 62 && days.size > 1 ? 'day' : span <= 366 * 3.1 && days.size > span / 90 ? 'month' : 'year')
        const cut = { year: 4, month: 7, day: 10 }[bucket]
        const by = new Map<string, [number, number]>(), week = new Map<number, [number, number]>(), hour = new Map<number, [number, number]>()
        // the same day is written once, not for every row
        const names = new Map<number, string>()
        for (const i of rows) {
          const v = valueOf(i)
          if (Number.isNaN(at[i]) || Number.isNaN(v)) continue
          const day = Math.floor(at[i] / 86_400_000)
          let name = names.get(day)
          if (!name) names.set(day, (name = iso(at[i]).slice(0, cut)))
          add(by, name, v)
          add(week, (day + 3) % 7, v)
          if (times) add(hour, Math.floor((at[i] - day * 86_400_000) / 3_600_000), v)
        }
        // also those in between in which there was nothing
        for (let d = new Date(min); ; ) {
          const key = d.toISOString().slice(0, cut)
          const x = by.get(key)
          out.series.push({ key, n: x ? done(x) : 0 })
          if (key >= iso(max).slice(0, cut) || out.series.length > 400) break
          d = new Date(Date.UTC(d.getUTCFullYear() + (bucket === 'year' ? 1 : 0), d.getUTCMonth() + (bucket === 'month' ? 1 : 0), bucket === 'day' ? d.getUTCDate() + 1 : 1))
        }
        const list = (m: Map<number, [number, number]>, n: number) => Array.from({ length: n }, (_, i) => (m.has(i) ? done(m.get(i)!) : 0))
        // a table with one line a month knows nothing about weekdays
        if (days.size >= 14 && !gain) {
          out.weekdays = list(week, 7)
          if (times) out.hours = list(hour, 24)
        }
      }
    }
    for (const col of q.tops) {
      const { values, codes } = this.t.column(col), by = new Map<number, [number, number]>()
      for (const i of rows) {
        const v = valueOf(i)
        if (!Number.isNaN(v) && values[codes[i]]) add(by, codes[i], v)
      }
      out.tops.push({ col, distinct: by.size, items: [...by].map(([code, x]) => ({ value: values[code], n: done(x) })).sort((a, b) => b.n - a.n).slice(0, 50) })
    }
    return out
  }

  /** Which rows a page of the table shows, sorted and searched. */
  order({ columns, filters, span, date, sort, query }: { columns: Column[]; filters: Filter[]; span?: string; date?: number; sort?: { col: number; desc: boolean }; query?: string }): Uint32Array {
    let rows = this.rowsOf(columns, filters, date, span)
    const q = query?.trim().toLowerCase()
    if (q) rows = rows.filter((i) => this.t.row(i).some((c) => c.toLowerCase().includes(q)))
    if (sort) {
      const col = columns[sort.col], dir = sort.desc ? -1 : 1
      const nums = col.type === 'date' ? this.dateColumn(sort.col, col).at : col.type === 'number' || col.type === 'duration' ? this.numberColumn(sort.col, col) : null
      if (nums) rows.sort((a, b) => (Number.isNaN(nums[a]) ? 1 : Number.isNaN(nums[b]) ? -1 : (nums[a] - nums[b]) * dir))
      else {
        const { values, codes } = this.t.column(sort.col), collator = new Intl.Collator(locale, { numeric: true })
        const place = new Int32Array(values.length)
        values.map((v, i) => [v, i] as const).sort((a, b) => collator.compare(a[0], b[0])).forEach(([, i], n) => (place[i] = n))
        rows.sort((a, b) => (!values[codes[a]] ? 1 : !values[codes[b]] ? -1 : (place[codes[a]] - place[codes[b]]) * dir))
      }
    }
    return Uint32Array.from(rows)
  }
}
