import { randomBytes } from 'node:crypto'
import { EMPTY_FILTER } from '@/model/filter'
import { expect, newPerson, newPhoto, openApp, test } from './app'
import { api } from './server'

test('Wer schnell durch die Fotos scrollt, sieht zuerst die, bei denen er anhält', async ({ page, request }, { project }) => {
  test.skip(project.name === 'phone', 'the same on a phone')
  // not newName: the search forgives typing mistakes and would find those of other tests too
  const name = randomBytes(8).toString('hex'), ids: string[] = []
  // each a day older than the one before: the first is at the top
  for (let i = 0; i < 160; i++) ids.push(await newPhoto(`${name} ${i}.`, [7, 51], undefined, { w: 4, h: 3 }, { dates: [{ id: 'd', label: 'Aufgenommen', value: new Date(Date.UTC(1950, 5, 1) - i * 864e5).toISOString().slice(0, 10) }] }))
  await Promise.all(ids.map((id) => Promise.all([64, 400, 1600].map((px) => request.put(api(`/media/${id}/preview/${px}`), { data: Buffer.from('bild'), headers: { 'content-type': 'image/webp' } })))))
  // a slow connection
  const asked: number[] = []
  await page.context().route((url) => /\/media\/[^/]+\/400$/.test(url.pathname), async (route) => {
    asked.push(ids.indexOf(new URL(route.request().url()).pathname.split('/').at(-2)!))
    await new Promise((r) => setTimeout(r, 600))
    await route.continue()
  })
  await openApp(page, (await newPerson('Otto')).id, { view: 'photos', ui: { photoPage: 'all', photoStacks: false, filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: name }] } } })
  const grid = page.locator('[data-photo-grid]')
  await expect(grid.getByTitle(`${name} 0.`, { exact: true })).toBeVisible()
  // past everything, with a moment at each stop
  await grid.evaluate(async (el) => {
    for (let i = 1; i <= 8; i++) {
      el.scrollTop = ((el.scrollHeight - el.clientHeight) * i) / 8
      await new Promise((r) => setTimeout(r, 60))
    }
  })
  await expect(grid.getByTitle(`${name} 159.`, { exact: true })).toBeVisible()
  const shown = await grid.evaluate((el, name) => [...el.querySelectorAll<HTMLElement>('[data-tile]')].filter((t) => t.getBoundingClientRect().top < innerHeight && t.getBoundingClientRect().bottom > 0).map((t) => Number(t.title.slice(name.length + 1, -1))), name)
  await expect.poll(() => shown.filter((i) => !asked.includes(i)), { timeout: 15_000 }).toEqual([])
  // what was on its way when the scrolling stopped is still finished, then it is their turn: long before the more than a hundred that were scrolled past
  expect(Math.max(...shown.map((i) => asked.indexOf(i)))).toBeLessThan(60)
})
