import type { Page } from '@playwright/test'
import type { MediaCreate } from '@/model/media'
import { expect, newPerson, openApp, ready, reopenApp, test } from './app'
import { api, URL as SERVER } from './server'

/*
 * With more photos than a page holds in memory (mediaStore.ts) everything looks as if they were all
 * there. Here a page holds only ten.
 */

const few = (page: Page) => page.addInitScript(() => localStorage.setItem('photosInMemory', '10'))

/** A year no other test has photos of. */
const longAgo = () => 1100 + Math.floor(Math.random() * 700)
/** Photos from long ago, each a day later than the one before, with `who` on them. */
async function oldPhotos(who: string | string[], count: number, year: number, geo = '-45.5,170.5') {
  // the search forgives typing mistakes: nothing that looks like the words of other tests
  const word = Array.from({ length: 12 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('')
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    const id = crypto.randomUUID()
    const entry: MediaCreate = { by: 'test', at: Date.now(), name: `${word} ${i}.png`, mime: 'image/png', size: 1, hash: id, w: 3, h: 2, props: { title: `${word} ${i}`, geo, dates: [{ id: 'd', label: 'Aufgenommen', value: `${year}-03-${String(i + 1).padStart(2, '0')}T12:00` }] }, links: [who].flat().map((thing) => ({ id: crypto.randomUUID(), thing })) }
    const made = await fetch(SERVER + api(`/media/${id}`), { method: 'POST', body: JSON.stringify(entry) })
    if (!made.ok) throw new Error(`Photo: ${made.status}`)
    ids.push(id)
  }
  return { word, ids }
}

test('Auch die ältesten Fotos sind im Raster, im Album und auf der Seite einer Person', async ({ page }) => {
  const anna = await newPerson('Anna'), { word } = await oldPhotos(anna.id, 24, longAgo())
  await few(page)
  await openApp(page, anna.id, { view: 'photos', ui: { photoPage: 'albums' } })
  await ready(page)
  // the album counts all of them, and shows them
  const album = page.getByRole('button', { name: new RegExp(`${anna.name}\\s*24`) })
  await album.click()
  const grid = page.locator('[data-photo-grid]')
  await expect(grid.getByTitle(`${word} 23`)).toBeVisible()
  await expect(async () => {
    await grid.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(grid.getByTitle(`${word} 0`, { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass()
  await grid.getByTitle(`${word} 0`, { exact: true }).click()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('[data-now]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.openPhoto as string)).not.toBe('')
})

test('Alle Fotos: das Raster geht bis zum ältesten', async ({ page }) => {
  const anna = await newPerson('Anna'), { word } = await oldPhotos(anna.id, 20, 1050 - Math.floor((Date.now() / 60_000) % 40))
  await few(page)
  await openApp(page, anna.id, { view: 'photos', ui: { photoPage: 'all', photoStacks: false } })
  const grid = page.locator('[data-photo-grid]')
  await expect(async () => {
    await grid.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(grid.getByTitle(`${word} 0`, { exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass()
})

test('Alte Fotos werden durch Suchen gefunden und verschwinden beim Löschen', async ({ page }, { project }) => {
  test.skip(project.name === 'phone', 'the same on a phone')
  const anna = await newPerson('Anna'), { word } = await oldPhotos(anna.id, 18, longAgo())
  await few(page)
  await openApp(page, anna.id, { view: 'photos', ui: { photoPage: 'all', filter: { query: '', tokens: [{ k: 'text', id: word }], categories: [], coreOnly: false, showOrgs: true, sort: 'name' } as never } })
  const tiles = page.locator('[data-photo-grid]').getByTitle(new RegExp(`^${word} \\d+$`))
  await expect(tiles).toHaveCount(18, { timeout: 15_000 })
  await page.evaluate(async (word) => {
    const act = (globalThis as unknown as { contacts: (name: string, input: unknown) => Promise<{ items?: { id: string; name: string }[] }> }).contacts
    const { items } = await act('list_media', { query: word, limit: 50 })
    await act('delete', { id: items!.find((x) => x.name === `${word} 3`)!.id })
  }, word)
  await expect(tiles).toHaveCount(17, { timeout: 15_000 })
})

test('Der Rückblick zeigt Fotos aus einem Jahr, das nicht im Speicher ist', async ({ page }) => {
  const anna = await newPerson('Anna')
  const year = longAgo()
  await oldPhotos(anna.id, 20, year)
  await few(page)
  await openApp(page, anna.id, { view: 'events', ui: { calendar: { mode: 'past', span: 'month', day: `${year}-03-10` } as never } })
  await expect(page.getByText('Fotos (20)')).toBeVisible()
})

test('Auch mit wenig im Speicher stimmt, wie oft zwei zusammen auf Fotos sind und wie viele an einem Ort stehen', async ({ page }) => {
  const anna = await newPerson('Anna'), ben = await newPerson('Ben')
  // somewhere in the Pacific, where no other test takes photos
  const lat = (-10 - Math.random() * 20).toFixed(4), lng = (-150 + Math.random() * 20).toFixed(4)
  await oldPhotos([anna.id, ben.id], 24, longAgo(), `${lat},${lng}`)
  await few(page)
  await openApp(page, anna.id, { open: { kind: 'things', ids: [anna.id] } })
  await expect(page.getByText('24 Fotos').filter({ visible: true }).first()).toBeVisible()
  await reopenApp(page, { history: [{ kind: 'area', id: `${lng}0,${lat}0,100` }] })
  await expect(page.getByText('Fotos · 24').filter({ visible: true }).first()).toBeVisible()
})
