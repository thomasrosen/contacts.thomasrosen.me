import { tr } from '../i18n'
import type { TableInfo } from './media'
import { Counter, describe, Table, tableText, type Ask } from './table'

/* Reads one table and answers questions about it (asked by tableFile.ts). */

let table: Table | null = null
let counter: Counter | null = null
let shown: { key: string; rows: Uint32Array } | null = null

export type Page = Parameters<Counter['order']>[0] & { from: number; to: number }
export type TableCall =
  | { do: 'open'; file: Blob; name: string; header?: boolean }
  | { do: 'ask'; ask: Ask }
  | { do: 'rows'; page: Page }
/** `at`: where the row begins in the text, `n`: which one it is there. */
export type TableRow = { n: number; at: number; cells: string[] }
export type Rows = { total: number; rows: TableRow[]; /** what stands between the cells */ sep: string }
export type TableAnswer = { info: TableInfo; values: string[][] } | ReturnType<Counter['ask']> | Rows

async function run(call: TableCall): Promise<TableAnswer> {
  if (call.do === 'open') {
    table = new Table(await tableText(call.file, call.name), call.header)
    counter = new Counter(table)
    shown = null
    return describe(table)
  }
  if (!table || !counter) throw new Error(tr('tableView.no-table'))
  if (call.do === 'ask') return counter.ask(call.ask)
  const { from, to, ...how } = call.page, key = JSON.stringify(how)
  if (shown?.key !== key) shown = { key, rows: counter.order(how) }
  const t = table
  return { total: shown.rows.length, rows: [...shown.rows.subarray(from, to)].map((i) => ({ n: i, at: t.at(i), cells: t.raw(i) })), sep: t.sep }
}

self.onmessage = async (e: MessageEvent<{ id: number; call: TableCall }>) => {
  const { id, call } = e.data
  try {
    self.postMessage({ id, result: await run(call) })
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message })
  }
}
