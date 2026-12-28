import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'
import type { Media } from '@/model/media'
import { addLink, createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { askHere, expect, libraryHere, newName, newPerson, newPhoto, openApp, previewHere, reopenApp, test } from './app'
import { api, device } from './server'

/** Whether the file itself is in this browser. */
const fileHere = async (page: Page, id: string) => (await askHere(page, `/device/file/${id}/original`)).status === 200

test('Vorschauen macht das Gerät, auch aus HEIC; das Original verlässt es erst, wenn der Server es hat, und andere Geräte laden nur, was sie zeigen', async ({ page, browser, request }) => {
  const name = `${newName()}.heic`, { id: person, name: whole } = await newPerson('Anna')
  await openApp(page, person, { view: 'photos' })
  // the same file is there only once: an empty box at its end makes it another one
  const text = Buffer.from(name), own = Buffer.concat([Buffer.from([0, 0, 0, 8 + text.length]), Buffer.from('free'), text])
  let through = false
  await page.route((url) => /\/media\/[^/]+\/file$/.test(url.pathname), (route) => (through ? route.continue() : route.fulfill({ status: 503 })))
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Fotos' }).click()
  await (await chooser).setFiles({ name, mimeType: 'image/heic', buffer: Buffer.concat([await readFile(path.join(import.meta.dirname, 'bild.heic')), own]) })

  const entry = async () => ((await (await request.get(api('/media'))).json()) as { entries: Media[] }).entries.find((m) => m.name === name)
  // the others see it before the file is there
  await expect.poll(async () => (await entry())?.preview, { timeout: 20_000 }).toBe('ok')
  const m = (await entry())!
  expect(m).toMatchObject({ ready: false, w: 900, h: 600 })
  expect(await fileHere(page, m.id)).toBe(true)
  through = true
  await page.reload()
  await expect.poll(async () => (await entry())?.ready).toBe(true)
  await expect.poll(() => fileHere(page, m.id)).toBe(false)

  // a new device: not the whole library, only what is shown and what is close to what was opened
  const d = await device(), friend = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Ben' }])
  addLink(d.doc, 'test', person, friend, 'parent', 'ab')
  await d.close()
  const other = await (await browser.newContext()).newPage(), here = () => previewHere(other, m.id, 64)
  await openApp(other, person, { view: 'contacts' })
  await other.getByText(whole).filter({ visible: true }).last().click()
  expect((await libraryHere(other)).map((x) => x.id)).toContain(m.id)
  await other.waitForTimeout(2500)
  expect(await here()).toBe(false)
  await request.patch(api(`/media/${m.id}`), { data: { by: 'test', links: [{ id: 'l1', thing: friend }] } })
  await other.reload()
  await expect.poll(here).toBe(true)

  await other.context().route((url) => /\/media\/[^/]+\/(400|1600|original)$/.test(url.pathname) || (url.pathname.endsWith('/media/previews') && url.searchParams.get('size') !== '64'), (route) => route.abort())
  await askHere(other, '/device/empty', null)
  await reopenApp(other, { mainView: 'photos', page: null })
  await other.getByRole('button', { name: /^Alle/ }).click()
  await expect.poll(() => other.getByTitle(name).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64)
  await other.context().close()
})

test('Alle Vorschauen lädt das Gerät erst, wenn man es in der Statistik sagt', async ({ page, request }) => {
  const { id } = await newPerson('Anna'), photo = await newPhoto(newName(), [7, 50])
  for (const px of [64, 400, 1600]) expect((await request.put(api(`/media/${photo}/preview/${px}`), { data: Buffer.from('bild'), headers: { 'content-type': 'image/webp' } })).ok()).toBe(true)
  await openApp(page, id, { view: 'stats' })
  expect((await libraryHere(page)).map((x) => x.id)).toContain(photo)
  expect(await previewHere(page, photo, 64)).toBe(false)
  await page.getByRole('button', { name: 'Alle Vorschauen laden' }).click()
  await expect(page.getByText('Alle Vorschauen sind auf diesem Gerät.')).toBeVisible()
  for (const px of [64, 400]) expect(await previewHere(page, photo, px)).toBe(true)
  expect((await askHere(page, `/media/${photo}/400`)).text).toBe('bild')
})
