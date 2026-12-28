import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import type { Media } from '@/model/media'
import { expect, newName, newPerson, openApp, test } from './app'
import { api } from './server'

/** What this device has in one of its databases, by id. */
const stored = (page: Page, db: string, store: string) =>
  page.evaluate(async ([db, store]) => (await indexedDB.databases()).some((d) => d.name === db) ? new Promise<string[]>((resolve) => {
    const req = indexedDB.open(db)
    req.onsuccess = () => {
      const all = req.result.transaction(store).objectStore(store).getAllKeys()
      all.onsuccess = () => (req.result.close(), resolve(all.result.map(String)))
    }
  }) : [], [db, store])

test('Vorschauen macht das Gerät, auch aus HEIC; das Original verlässt es erst, wenn der Server es hat, und andere Geräte haben die kleinste auch ohne Internet', async ({ page, browser, request }) => {
  const name = `${newName()}.heic`, { id: person } = await newPerson('Anna')
  await openApp(page, person, { view: 'photos' })
  let through = false
  await page.route((url) => /\/media\/[^/]+\/file$/.test(url.pathname), (route) => (through ? route.continue() : route.fulfill({ status: 503 })))
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Fotos' }).click()
  await (await chooser).setFiles({ name, mimeType: 'image/heic', buffer: await readFile(path.join(import.meta.dirname, 'bild.heic')) })

  const entry = async () => ((await (await request.get(api('/media'))).json()) as { entries: Media[] }).entries.find((m) => m.name === name)
  // the others see it before the file is there
  await expect.poll(async () => (await entry())?.preview, { timeout: 20_000 }).toBe('ok')
  const m = (await entry())!
  expect(m).toMatchObject({ ready: false, w: 900, h: 600 })
  expect(await stored(page, 'media', 'files')).toContain(m.id)
  through = true
  await page.reload()
  await expect.poll(async () => (await entry())?.ready).toBe(true)
  await expect.poll(() => stored(page, 'media', 'files')).not.toContain(m.id)

  const other = await (await browser.newContext()).newPage()
  await openApp(other, person, { view: 'photos' })
  await expect.poll(() => stored(other, 'mediaTiny', 'tiny')).toContain(m.id)
  await other.context().route((url) => /\/media\/[^/]+\/(400|1600|original)$/.test(url.pathname), (route) => route.abort())
  await other.evaluate(() => caches.delete('media-v1'))
  await other.reload()
  await other.getByRole('button', { name: /^Alle/ }).click()
  await expect.poll(() => other.getByTitle(name).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64)
  await other.context().close()
})
