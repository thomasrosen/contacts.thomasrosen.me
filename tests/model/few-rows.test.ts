import { expect, test } from 'vitest'
import { memory } from './library'
import { MediaLibrary } from '@/server/media'
import type { Sql } from '@/server/ports'

/*
 * Cloudflare counts every row the database reads, and stops the server for the rest of the day after
 * 5 million (2026-12-29). What happens with every start and every change must not go through all photos.
 */

/** A library that notes down which of its questions go through a whole table. */
function watched() {
  const { db, sql, store } = memory(), whole: string[] = []
  let on = false
  const watching: Sql = {
    exec: (q: string, ...args: never[]) => {
      if (on && /^\s*SELECT/i.test(q))
        for (const { detail } of db.prepare(`EXPLAIN QUERY PLAN ${q}`).all(...args) as { detail: string }[])
          // an index with only a part of the rows is fine
          if (/^SCAN (media|m|media_text|t|media_links)\b/.test(detail) && !detail.includes('media_noted')) whole.push(`${detail}: ${q}`)
      return sql.exec(q, ...args)
    },
  } as Sql
  const library = new MediaLibrary({ sql: watching, files: store, cut: async () => new Uint8Array(), transaction: (f) => f(), changed: () => {}, broadcast: () => {}, noted: () => {} })
  const add = db.prepare("INSERT INTO media (id, seq, name, mime, size, hash, ready, preview, props, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, 1, ?, 1, 'ok', ?, 5, '', 6, '')")
  for (let i = 1; i <= 300; i++) add.run(`photo${i}`, i, `${i}.jpg`, 'image/jpeg', `${i}`, i % 100 ? '{}' : '{"noteOf":"x","written":true}')
  db.exec('ANALYZE')
  return { library, db, whole, watch: () => void (on = true) }
}

test('Start und Änderungen lesen nicht alle Fotos', async () => {
  const { library, whole, watch } = watched()
  const [since, texts] = library.lastChange().split(' ').map(Number)
  watch()
  library.noteState()
  library.count()
  await library.tidy(since, texts)
  await library.request(new Request(`https://x/media?since=${since}`), '/media')
  expect(whole).toEqual([])
})

test('was zu Notizen gehört, wird trotzdem bemerkt', () => {
  const { library, db } = watched(), before = library.noteState()
  db.exec("UPDATE media SET seq = 301 WHERE id = 'photo1'")
  expect(library.noteState()).toBe(before)
  db.exec("UPDATE media SET seq = 302 WHERE id = 'photo100'")
  expect(library.noteState()).not.toBe(before)
})

test('Aufräumen findet, was seit dem letzten Mal dazukam', async () => {
  const { library, db } = watched(), [since, texts] = library.lastChange().split(' ').map(Number)
  db.exec(`UPDATE media SET seq = 301, props = '{"note":"Am See"}' WHERE id = 'photo1'`)
  await library.tidy(since, texts)
  expect(db.prepare("SELECT COUNT(*) AS n FROM media WHERE name = 'Notiz.md'").get()).toMatchObject({ n: 1 })
})

test('Speicherplatz: nur was wirklich hier liegt', () => {
  const { library, db } = watched()
  db.exec(`UPDATE media SET size = 100, away = 1 WHERE id = 'photo1'`)
  db.exec(`UPDATE media SET size = 1000, ready = 0 WHERE id = 'photo2'`)
  db.exec(`UPDATE media SET props = '{"video":{"stream":7}}' WHERE id = 'photo3'`)
  expect(library.stats()).toEqual({ n: 299, pictures: 299, bytes: 298 + 7, originals: 298, previews: 7 })
})

test('Stapel: gelesen wird nur, was neu ist, und ihre eigene Tabelle nur nach einer Änderung', async () => {
  const { library, db, whole, watch } = watched()
  const ask = async (q: object) => {
    const res = await library.request(new Request('https://x/media/find/piles', { method: 'POST', body: JSON.stringify({ events: [], front: [], ...q }) }), '/media/find/piles')
    return (await res!.json()) as { of: string; items?: unknown[] }
  }
  // all of one day
  expect((await ask({ files: true })).items).toHaveLength(1)
  watch()
  await ask({ files: true })
  await ask({ files: true, by: 'match' })
  db.prepare("UPDATE media SET seq = 301, props = '{\"title\":\"Neu\"}' WHERE id = 'photo7'").run()
  await ask({ files: true, by: 'type' })
  expect(whole).toEqual([])
})
