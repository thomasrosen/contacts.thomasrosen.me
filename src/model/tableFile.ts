import { locale } from '../i18n'
import type * as Y from 'yjs'
import type { Media, TableInfo } from './media'
import { linkMedia, mediaFile, mediaOf, patchMedia } from './mediaStore'
import { isDeleted, liveThings, resolveWho, getThing, displayName, uid } from './ops'
import { namesOf } from './fuzzy'
import { KIND } from './schema'
import { openText } from './mediaText'
import { cellRange, cellsAt, cellText, type Answer, type Ask } from './table'
import type { Page, Rows, TableCall, TableRow } from './table.worker'
import { fold } from './text'

/* A table that is open: its worker, and the names in it that are people or organisations here. */

export type OpenTable = {
  info: TableInfo
  /** how it reads right now, whatever was said about it before */
  fresh: TableInfo
  /** what stands in its text columns, the most frequent first */
  values: string[][]
  ask: (q: Ask) => Promise<Answer>
  rows: (p: Page) => Promise<Rows>
  close: () => void
}

export async function openTable(file: Blob, name: string, header?: boolean): Promise<OpenTable> {
  const worker = new Worker(new URL('./table.worker.ts', import.meta.url), { type: 'module', name: locale })
  const waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>()
  let n = 0
  worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const w = waiting.get(e.data.id)
    waiting.delete(e.data.id)
    if (e.data.error !== undefined) w?.no(new Error(e.data.error))
    else w?.ok(e.data.result as never)
  }
  worker.onerror = (e) => {
    for (const w of waiting.values()) w.no(new Error(e.message))
    waiting.clear()
  }
  const call = <T>(c: TableCall) =>
    new Promise<T>((ok, no) => {
      waiting.set(++n, { ok, no })
      worker.postMessage({ id: n, call: c })
    })
  try {
    const { info, values } = await call<{ info: TableInfo; values: string[][] }>({ do: 'open', file, name, header })
    return { info, fresh: info, values, ask: (ask) => call({ do: 'ask', ask }), rows: (page) => call({ do: 'rows', page }), close: () => worker.terminate() }
  } catch (err) {
    worker.terminate()
    throw err
  }
}

/** Everybody by name; a name two people have says nothing. */
export function nameIndex(doc: Y.Doc) {
  const by = new Map<string, string>()
  for (const kind of [KIND.person, KIND.org])
    for (const [id, t] of liveThings(doc, kind)) for (const n of new Set([displayName(t), ...(kind === KIND.org ? [] : namesOf(t))].map((x) => fold(x.trim())))) if (n) by.set(n, by.has(n) && by.get(n) !== id ? '' : id)
  return by
}
/** Who a name in a table is: as said by hand, else whoever is called so. */
export function whoIn(doc: Y.Doc, info: TableInfo, col: number, value: string, names: Map<string, string>): string {
  const own = info.who?.[`${col}|${value}`]
  if (own !== undefined) {
    const id = own && resolveWho(doc, own)
    return id && !isDeleted(getThing(doc, id)) ? id : ''
  }
  return names.get(fold(value.trim())) ?? ''
}

/** Text columns in which most names are known here become people or organisations. */
export function withNames(doc: Y.Doc, info: TableInfo, values: string[][]): TableInfo {
  const names = nameIndex(doc)
  return {
    ...info,
    columns: info.columns.map((c, i) => {
      const list = values[i] ?? []
      if (c.type !== 'text' || !list.length) return c
      const found = list.map((v) => names.get(fold(v))).filter((id): id is string => !!id)
      if (found.length < Math.max(1, list.length * 0.5)) return c
      const orgs = found.filter((id) => getThing(doc, id)?.get('kind') === KIND.org).length
      return { ...c, type: orgs > found.length / 2 ? 'org' : 'person' }
    }),
  }
}

/** Read again with or without names in its first line. */
export async function rereadTable(doc: Y.Doc, user: string, m: Media, header: boolean) {
  const t = await openTable(await mediaFile(m), m.name, header)
  t.close()
  patchMedia(m.id, { by: user, props: { table: withNames(doc, t.info, t.values) } })
}

/** Changes one cell of a table that is kept as text; false: somebody changed that row meanwhile. */
export async function writeCell(id: string, row: TableRow, sep: string, col: number, value: string): Promise<boolean> {
  const o = await openText(id), text = o.text.toString()
  const same = cellsAt(text, row.at, sep).every((c, i) => c === (row.cells[i] ?? ''))
  if (same) {
    const { from, to, before } = cellRange(text, row.at, sep, col)
    o.text.doc!.transact(() => {
      if (to > from) o.text.delete(from, to - from)
      o.text.insert(from, before + cellText(value, sep))
    })
  }
  o.close()
  return same
}
/** An empty row at the end. */
export async function addRow(id: string, sep: string, width: number) {
  const o = await openText(id), text = o.text.toString()
  // a row without anything would not be one
  o.text.insert(text.length, `${text && !text.endsWith('\n') ? '\n' : ''}${width > 1 ? sep.repeat(width - 1) : '""'}\n`)
  o.close()
}

/** Few enough to say that a table is about them. */
const ABOUT = 12
/** Reads a new table once: what its columns are, and who it is about. */
export async function studyTable(doc: Y.Doc, user: string, m: Media, file?: Blob): Promise<OpenTable> {
  const t = await openTable(file ?? (await mediaFile(m)), m.name, m.props.table?.header)
  const info = withNames(doc, t.info, t.values)
  if (!mediaOf(m.id)?.props.table) {
    patchMedia(m.id, { by: user, props: { table: info } })
    const names = nameIndex(doc)
    info.columns.forEach((c, i) => {
      if ((c.type !== 'person' && c.type !== 'org') || t.values[i].length > ABOUT) return
      for (const v of t.values[i]) {
        const id = whoIn(doc, info, i, v, names)
        if (id && !mediaOf(m.id)?.links.some((l) => resolveWho(doc, l.thing) === id)) linkMedia(m.id, user, { id: uid(), thing: id })
      }
    })
  }
  return { ...t, info, fresh: info }
}
