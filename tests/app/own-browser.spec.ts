import path from 'node:path'
import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import type { startServer as Start } from '../browser/page'

/*
 * The server of the cloud, started in the browser by its own script (src/browser): the same code,
 * with SQLite as WebAssembly and a private folder.
 */

declare const startServer: typeof Start
let vite: ViteDevServer
test.beforeAll(async () => {
  const root = path.resolve(import.meta.dirname, '../..')
  vite = await createServer({ configFile: false, root, logLevel: 'error', cacheDir: 'node_modules/.vite-own-browser', optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'], entries: ['tests/browser/index.html'] }, server: { port: 4750, strictPort: true, hmr: false, watch: null } })
  await vite.listen()
})
test.afterAll(() => vite.close())

test('Derselbe Server läuft im Browser und behält alles, auch wenn der Tab zugeht', async ({ context }) => {
  const open = async () => {
    const page = await context.newPage()
    await page.goto('http://localhost:4750/tests/browser/index.html')
    await page.waitForFunction(() => 'startServer' in globalThis)
    return page
  }
  const ID = '11111111-2222-4333-8444-555555555555', page = await open()
  const made = await page.evaluate(async (id) => {
    const s = await startServer('test')
    const entry = { by: 'test', at: 1, name: 'brief.bin', mime: 'application/octet-stream', size: 5, hash: id, props: { title: 'Brief' }, links: [] }
    const create = await s.ask(`/media/${id}`, 'POST', JSON.stringify(entry))
    const file = await s.ask(`/media/${id}/file`, 'PUT', 'hallo')
    const first = new Promise<number>((r) => (s.connect().onmessage = (e: MessageEvent<Uint8Array>) => r(e.data[0])))
    return { create, file, first: await first }
  }, ID)
  expect([made.create.status, made.file.status, made.first], made.file.text).toEqual([200, 200, 0])

  // a second tab waits for the first and then goes on with its data
  const other = await open()
  const later = other.evaluate(async (id) => {
    const s = await startServer('test')
    return [await s.ask('/media?since=0'), await s.ask(`/media/${id}/original`)]
  }, ID)
  await page.close()
  const [list, file] = await later
  expect(JSON.parse(list.text).entries).toMatchObject([{ id: ID, ready: true, props: { title: 'Brief' } }])
  expect(file).toEqual({ status: 200, text: 'hallo' })
})
