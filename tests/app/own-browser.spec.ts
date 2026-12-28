import type { Page } from '@playwright/test'
import type { Media } from '@/model/media'
import { getThing, liveThings } from '@/model/ops'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { api, device } from './server'

/*
 * The server in the browser (src/browser), which is all the app asks: one for all tabs, brought up
 * to date with the cloud.
 */

type Ask = (path: string, init?: { method?: string; body?: string }) => Promise<Response>
/** Asks the server of this browser. */
const ask = (page: Page, path: string) => page.evaluate(async (path) => (await (globalThis as unknown as { contacts: { server: Ask } }).contacts.server(path)).text(), path)
const names = async (page: Page) => ((JSON.parse(await ask(page, '/media?since=0')) as { entries: Media[] }).entries).map((m) => m.name)
const ready = (page: Page) => page.waitForFunction(() => 'contacts' in globalThis)
const addNote = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Fotos' }).click()
  await (await chooser).setFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><text>${name}</text></svg>`) })
}

test('Ein neuer Browser lädt alles aus der Cloud, geht danach auch ohne Netz auf und schickt später, was dazukam', async ({ page, context, request }) => {
  const photo = newName(), { id } = await newPerson('Otto')
  await newPhoto(photo, [7, 50])
  await openApp(page, id, { view: 'photos' })
  await ready(page)
  expect((await names(page)).some((n) => n.startsWith(photo))).toBe(true)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()

  await context.setOffline(true)
  await page.reload()
  await ready(page)
  await expect(page.getByTitle(/Einstellungen$/).getByLabel('Offline')).toBeVisible()
  const added = `${newName()}.svg`
  await addNote(page, added)
  await expect.poll(() => names(page)).toContain(added)
  // closed before there was a net: it is still there, and goes when there is one
  await page.reload()
  await ready(page)
  expect(await names(page)).toContain(added)
  const cloud = async () => ((await (await request.get(api('/media'))).json()) as { entries: Media[] }).entries.find((m) => m.name === added)
  expect(await cloud()).toBeUndefined()
  await context.setOffline(false)
  await expect.poll(async () => (await cloud())?.ready, { timeout: 30_000 }).toBe(true)
  await expect(page.getByTitle(/Einstellungen$/).getByLabel('Synchron', { exact: true })).toBeVisible({ timeout: 15_000 })
})

test('Mehrere Tabs teilen sich einen Server; geht der Tab zu, in dem er läuft, macht ein anderer weiter', async ({ context }) => {
  const { id } = await newPerson('Otto'), first = await context.newPage()
  await openApp(first, id, { view: 'photos' })
  await ready(first)
  const other = await context.newPage(), third = await context.newPage()
  for (const p of [other, third]) {
    await p.goto('/')
    await ready(p)
  }
  const a = `${newName()}.svg`, b = `${newName()}.svg`
  await addNote(other, a)
  await expect.poll(() => names(third)).toContain(a)
  await first.close()
  await addNote(third, b)
  await expect.poll(() => names(other), { timeout: 15_000 }).toContain(b)
  // the address book goes from one to the other as well
  const d = await device(), before = liveThings(d.doc).length
  await d.close()
  expect(before).toBeGreaterThan(0)
  const late = await newPerson('Ida')
  for (const p of [other, third]) await expect.poll(() => p.evaluate(async (id) => JSON.stringify(await (globalThis as unknown as { contacts: (n: string, i: unknown) => Promise<unknown> }).contacts('get', { id })).includes('Ida'), late.id).catch(() => false), { timeout: 15_000 }).toBe(true)
})

test('In der Cloud ändert ein neuer Browser nichts', async ({ page, request }) => {
  await newPhoto(newName(), [7, 50])
  const { id } = await newPerson('Otto')
  await openApp(page, id, { view: 'contacts' })
  await ready(page)
  const all = async () => new Map(((await (await request.get(api('/media'))).json()) as { entries: Media[] }).entries.map((m) => [m.id, m]))
  const here = new Map((JSON.parse(await ask(page, '/media?since=0')) as { entries: Media[] }).entries.map((m) => [m.id, m])), there = await all()
  expect(here.size).toBeGreaterThan(0)
  // the same but for the number each server counts by itself
  for (const [id, m] of here) if (there.get(id)?.updatedAt === m.updatedAt) expect({ ...m, seq: 0 }).toEqual({ ...there.get(id), seq: 0 })
  const d = await device()
  expect(getThing(d.doc, id)).toBeTruthy()
  await d.close()
})
