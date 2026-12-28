import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { decodeUpdates, encodeUpdates } from '@/model/updates'
import { backupsToKeep, DAY } from '../../src/server/backups'
import { content, newBook, person } from './book'

describe('Backups', () => {
  const now = Date.UTC(2026, 11, 25, 12)
  it('dünnen alte aus, behalten aber jedes Jahr eins und immer das neueste', () => {
    // one a day for three years, thinned out every day as on the server
    let rows: { id: number; created_at: number }[] = []
    for (let d = 1100; d >= 0; d--) {
      const at = now - d * DAY
      rows.push({ id: d, created_at: at })
      const keep = backupsToKeep(rows, at)
      rows = rows.filter((r) => keep.has(r.id))
      expect(rows.some((r) => r.id === d)).toBe(true)
    }
    const age = (max: number) => rows.filter((r) => r.id < max).length
    expect(age(7)).toBe(7)
    expect(new Set(rows.map((r) => new Date(r.created_at).getUTCFullYear())).size).toBe(4)
    expect(rows.length).toBeLessThan(35)
  })
  it('behalten auch ein einziges uraltes', () => {
    expect([...backupsToKeep([{ id: 1, created_at: 0 }], now)]).toEqual([1])
    expect(backupsToKeep([], now).size).toBe(0)
  })
})

it('Ein großes Adressbuch in mehreren Stücken ergibt wieder dasselbe', async () => {
  const doc = await newBook()
  const parts = [Y.encodeStateAsUpdate(doc)]
  doc.on('update', (u: Uint8Array) => parts.push(u))
  for (const p of ['Anna', 'Ben', 'Clara']) person(doc, p)
  const load = (file: Uint8Array) => {
    const copy = new Y.Doc()
    for (const u of decodeUpdates(file)) Y.applyUpdate(copy, u)
    return content(copy)
  }
  expect(load(encodeUpdates(parts))).toEqual(content(doc))
  expect(load(Y.encodeStateAsUpdate(doc))).toEqual(content(doc)) // a plain update is read as well
})
