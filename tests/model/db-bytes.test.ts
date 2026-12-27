import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { dbBytes } from '@/model/dbBytes'

it('counts all entries of a database, also many, and leaves none behind that was not there', async () => {
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open('some', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('a')
      req.result.createObjectStore('b')
    }
    req.onsuccess = () => resolve(req.result)
  })
  const tx = db.transaction(['a', 'b'], 'readwrite')
  for (let i = 0; i < 450; i++) tx.objectStore('a').put(new Uint8Array(100), i)
  tx.objectStore('b').put({ text: 'abc' }, 1)
  await new Promise((resolve) => (tx.oncomplete = resolve))
  db.close()
  // a number as key is 8
  expect(await dbBytes('some', ['a'])).toBe(450 * 108)
  expect(await dbBytes('some')).toBe(450 * 108 + 8 + 7)
  expect(await dbBytes('none')).toBe(0)
  expect((await indexedDB.databases()).map((d) => d.name)).toEqual(['some'])
})
