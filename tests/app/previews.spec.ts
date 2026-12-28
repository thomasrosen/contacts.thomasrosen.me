import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import type { Media } from '@/model/media'
import { addLink, createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { expect, newName, newPerson, newPhoto, openApp, reopenApp, test } from './app'
import { api, device } from './server'

/** What this device has in one of its databases, by id. */
const stored = (page: Page, db: string, store: string) =>
  page.evaluate(async ([db, store]) => (await indexedDB.databases()).some((d) => d.name === db) ? new Promise<string[]>((resolve) => {
    const req = indexedDB.open(db)
    req.onsuccess = () => {
      const all = req.result.transaction(store).objectStore(store).getAllKeys()
      all.onsuccess = () => (req.result.close(), resolve(all.result.map(String)))
    }
  }) : [], [db, store])

test('Vorschauen macht das Gerät, auch aus HEIC; das Original verlässt es erst, wenn der Server es hat, und andere Geräte laden nur, was sie zeigen', async ({ page, browser, request }) => {
  const name = `${newName()}.heic`, { id: person, name: whole } = await newPerson('Anna')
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

  // a new device: not the whole library, only what is shown and what is close to what was opened
  const d = await device(), friend = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Ben' }])
  addLink(d.doc, 'test', person, friend, 'parent', 'ab')
  await d.close()
  const other = await (await browser.newContext()).newPage(), here = () => stored(other, 'mediaTiny', 'tiny')
  await openApp(other, person, { view: 'contacts' })
  await other.getByText(whole).filter({ visible: true }).last().click()
  await expect.poll(() => stored(other, 'media', 'entries')).toContain(m.id)
  await other.waitForTimeout(2500)
  expect(await here()).not.toContain(m.id)
  await request.patch(api(`/media/${m.id}`), { data: { by: 'test', links: [{ id: 'l1', thing: friend }] } })
  await other.reload()
  await expect.poll(here).toContain(m.id)

  await other.context().route((url) => /\/media\/[^/]+\/(400|1600|original)$/.test(url.pathname), (route) => route.abort())
  await other.evaluate(() => caches.delete('media-v1'))
  await reopenApp(other, { mainView: 'photos', page: null })
  await other.getByRole('button', { name: /^Alle/ }).click()
  await expect.poll(() => other.getByTitle(name).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64)
  await other.context().close()
})

test('Alle Vorschauen lädt das Gerät erst, wenn man es in der Statistik sagt', async ({ page, request }) => {
  const { id } = await newPerson('Anna'), photo = await newPhoto(newName(), [7, 50])
  for (const px of [64, 400, 1600]) expect((await request.put(api(`/media/${photo}/preview/${px}`), { data: Buffer.from('bild'), headers: { 'content-type': 'image/webp' } })).ok()).toBe(true)
  await openApp(page, id, { view: 'stats' })
  await expect.poll(() => stored(page, 'media', 'entries')).toContain(photo)
  expect(await stored(page, 'mediaTiny', 'tiny')).not.toContain(photo)
  await page.getByRole('button', { name: 'Alle Vorschauen laden' }).click()
  await expect(page.getByText('Alle Vorschauen sind auf diesem Gerät.')).toBeVisible()
  expect(await stored(page, 'mediaTiny', 'tiny')).toContain(photo)
  expect(await page.evaluate((id) => caches.match(`/media-cache/400/${id}`).then((r) => r?.text()), photo)).toBe('bild')
  await page.screenshot({ path: '/tmp/stats.png' })
})
