import type { Page } from '@playwright/test'
import { getThing, liveThings } from '@/model/ops'
import { expect, libraryHere, newName, newPerson, newPhoto, openApp, ready, test, libraryThere } from './app'
import { device } from './server'

/*
 * The server in the browser (src/browser), which is all the app asks: one for all tabs, brought up
 * to date with the cloud.
 */

const names = async (page: Page) => (await libraryHere(page)).map((m) => m.name)
const addNote = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Fotos' }).click()
  await (await chooser).setFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><text>${name}</text></svg>`) })
}

test('Ein neuer Browser lädt alles aus der Cloud, geht danach auch ohne Netz auf und schickt später, was dazukam', async ({ page, context }) => {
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
  const cloud = async () => (await libraryThere()).find((m) => m.name === added)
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

test('In der Cloud ändert ein neuer Browser nichts', async ({ page }) => {
  await newPhoto(newName(), [7, 50])
  const { id } = await newPerson('Otto')
  const all = async () => new Map((await libraryThere()).map((m) => [m.id, m]))
  // other tests add things meanwhile: only what was finished before
  const before = [...(await all()).values()].filter((m) => m.ready)
  expect(before.length).toBeGreaterThan(0)
  await openApp(page, id, { view: 'contacts' })
  await ready(page)
  await expect(page.getByTitle(/Einstellungen$/).getByLabel('Synchron', { exact: true })).toBeVisible()
  const here = new Map((await libraryHere(page)).map((m) => [m.id, m])), after = await all()
  for (const m of before) {
    const there = after.get(m.id)
    expect(there).toBeTruthy()
    // nor what some browser still had to make a preview of: that of another test may just have done so
    if (there!.updatedAt !== m.updatedAt || (m.preview === 'client' && there!.preview !== 'client')) continue
    expect(there).toEqual(m)
    // here the same but for the number each server counts by itself
    expect({ ...here.get(m.id), seq: 0 }).toEqual({ ...m, seq: 0 })
  }
  const d = await device()
  expect(getThing(d.doc, id)).toBeTruthy()
  await d.close()
})

test('Was im letzten Augenblick vor dem Schließen kam, ist beim nächsten Öffnen da', async ({ page }) => {
  const photo = await newPhoto(newName(), [7, 50]), { id } = await newPerson('Otto')
  await openApp(page, id, { view: 'photos' })
  await ready(page)
  for (const n of [1, 2, 3]) {
    const title = `Titel ${n}`
    // changed and gone in the same moment
    await Promise.all([
      page.waitForEvent('load'),
      page.evaluate(
        ([id, title]) => {
          void (globalThis as unknown as { contacts: { server: (path: string, init: object) => Promise<Response> } }).contacts.server(`/media/${id}`, { method: 'PATCH', body: JSON.stringify({ by: 'test', props: { title } }) })
          location.reload()
        },
        [photo, title],
      ),
    ])
    await expect.poll(async () => (await libraryHere(page)).find((m) => m.id === photo)?.props.title).toBe(title)
  }
})

test('Zweimal schnell hintereinander geschlossen: Das Letzte gilt, nicht das davor', async ({ page }) => {
  const photo = await newPhoto(newName(), [7, 50]), { id } = await newPerson('Otto')
  await openApp(page, id, { view: 'photos' })
  await ready(page)
  // two pages closed one after the other, and the next one finds what both left; the newer one comes first by its name
  await page.evaluate((id) => {
    const left = (at: number, title: string) => JSON.stringify({ at, asks: [{ path: `/media/${id}`, method: 'PATCH', text: JSON.stringify({ by: 'test', props: { title } }) }], changes: [] })
    addEventListener('pagehide', () => {
      for (let n = 1; n <= 6; n++) localStorage.setItem(`unsaid ${9 - n}`, left(n, `Titel ${n}`))
    })
  }, photo)
  await page.reload()
  const title = async () => (await libraryHere(page)).find((m) => m.id === photo)?.props.title
  await expect.poll(title).toBe('Titel 6')
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('unsaid ')))).toEqual([])
  expect(await title()).toBe('Titel 6')
  // and it gets to the cloud as well
  await expect.poll(async () => (await libraryThere()).find((m) => m.id === photo)?.props.title).toBe('Titel 6')
})
