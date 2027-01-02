import { randomBytes } from 'node:crypto'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { addPhotos, slowSending } from './photos'
import { device } from './server'
import { createThing, getThing, setVal } from '@/model/ops'
import { KIND } from '@/model/schema'

/** Not on stacks: with the many photos of other tests the new ones would lie in one of the whole month. */
const SIDE_BY_SIDE = { photoStacks: false }

test('Während Fotos hochgeladen werden, lässt sich ruhig scrollen', async ({ page }) => {
  const { id } = await newPerson('Anna')
  await openApp(page, id, { view: 'photos', ui: SIDE_BY_SIDE })
  await slowSending(page, 150_000)
  await addPhotos(page, 50)
  await page.getByRole('button', { name: /^Alle \d/ }).click()
  const grid = page.locator('[data-photo-grid]')
  const height = () => grid.evaluate((el) => el.scrollHeight)
  // all of them are there, only sending goes on
  await expect.poll(async () => { const a = await height(); await page.waitForTimeout(700); return a > 1600 && a === (await height()) }, { timeout: 20_000 }).toBe(true)
  await grid.hover()
  await grid.evaluate((el) => {
    const w = window as unknown as { seen: number[] }
    w.seen = []
    const look = () => (w.seen.push(el.scrollTop), requestAnimationFrame(look))
    look()
  })
  for (let i = 0; i < 60; i++) {
    await page.mouse.wheel(0, 15)
    await page.waitForTimeout(30)
  }
  await expect(page.getByTitle(/% hochgeladen/).first()).toBeAttached()
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  const back = seen.slice(1).filter((y, i) => y < seen[i] - 1)
  expect(back, 'jumped back while scrolling down').toEqual([])
  expect(seen.at(-1)).toBeGreaterThan(850)
})

test('Man sieht, wie weit das Hochladen ist und was danach noch kommt', async ({ page }) => {
  const { id } = await newPerson('Anna')
  await openApp(page, id, { view: 'photos', ui: SIDE_BY_SIDE })
  await slowSending(page, 40_000)
  const names = await addPhotos(page, 4)
  await page.getByRole('button', { name: /^\d+ (Datei wird|Dateien werden) hochgeladen$/ }).click()
  const steps = page.locator('[data-slot=popover-content]')
  await expect(steps).toContainText(/Hochladen\s*\d \/ 4/)
  await expect(steps).toContainText(/Personen finden\s*noch \d/)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /^Alle \d/ }).click()
  await page.getByTitle(names[3]).first().click()
  await page.getByRole('button', { name: 'Wird hochgeladen' }).click()
  await expect(steps).toContainText(/Hochladen\s*(Kommt noch|\d+ %)/)
  await expect(steps).toContainText(/Personen finden\s*Kommt noch/)
  await expect(steps).toContainText(/Inhalt und Text erkennen\s*(Kommt noch|Am Computer)/)
})

test('Was hochgeladen wird, steht ungestapelt ganz oben und in einer eigenen Gruppe, zurück geht es zu den Alben', async ({ page }) => {
  const { id } = await newPerson('Anna')
  // what was open last in the photos does not lead past the albums either
  await openApp(page, id, { view: 'photos', ui: { photoPage: 'all' } })
  await slowSending(page, 40_000)
  const names = await addPhotos(page, 4)
  const tiles = page.locator('[data-photo-grid] button[data-tile]')
  await expect.poll(() => tiles.evaluateAll((l) => l.slice(0, 4).map((e) => e.getAttribute('title')).sort())).toEqual([...names].sort())
  await page.getByRole('button', { name: /^Zurück/ }).click()
  await page.getByRole('button', { name: /^Wird hochgeladen 4$/ }).click()
  await expect(tiles).toHaveCount(4)
  await tiles.first().click()
  await expect(page.getByRole('button', { name: 'Wird hochgeladen', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Zurück/ }).click()
  await expect(page.locator('[data-photo-viewer]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Zurück zu Alben' }).click()
  await expect(page.getByRole('button', { name: /^Alle \d/ })).toBeVisible()
  // once all are there, the group is gone
  await expect(page.getByRole('button', { name: /^Wird hochgeladen \d/ })).toHaveCount(0, { timeout: 30_000 })
})

test('Fast gleiche Fotos liegen auf einem Stapel, im offenen Foto wechselt man zwischen ihnen', async ({ page, isMobile }) => {
  const { id } = await newPerson('Anna'), code = (n: number) => randomBytes(n).toString('base64')
  const same = { dhash: code(32), seen: { print: code(48) }, geo: undefined }, name = newName()
  const one = await newPhoto(`${name} eins`, [7, 50], undefined, undefined, same), two = await newPhoto(`${name} zwei`, [7, 50], undefined, undefined, same)
  const more = { ...same, dhash: code(32), seen: { print: code(48) } }
  for (const n of ['drei', 'vier']) await newPhoto(`${name} ${n}`, [7, 50], undefined, undefined, more)
  await openApp(page, id, { view: 'photos', ui: { photoPage: 'all', photoInfo: true, filter: { query: '', tokens: [{ k: 'text', id: name }], categories: [], coreOnly: false, showOrgs: true } as never } })
  const stack = page.locator(`[data-stack~="${one}"]`)
  await expect(stack).toHaveAttribute('data-stack', new RegExp(two))
  await expect(page.locator(`button:has([data-stack~="${one}"]) .map-count`)).toHaveText('2')
  // each lies where its place in the grid is, not only the first
  const piles = page.locator('.photo-stack')
  await expect(piles.nth(1)).toBeVisible()
  const off = await piles.evaluateAll((l) => (l as HTMLElement[]).map((e) => Math.hypot(e.offsetLeft - parseFloat(e.style.left), e.offsetTop - parseFloat(e.style.top))))
  expect(Math.max(...off)).toBeLessThan(2)
  await stack.click()
  const title = page.getByRole('textbox', { name: 'Titel' })
  if (isMobile) await page.getByRole('button', { name: 'Angaben' }).click()
  const before = await title.inputValue(), other = before.endsWith('eins') ? 'zwei' : 'eins'
  await page.getByTitle(`${name} ${other}`).first().click()
  await expect(title).toHaveValue(`${name} ${other}`)
  // said by hand it lies apart for good
  await page.getByText('Gehört nicht zum Stapel').click()
  await expect(page.getByText('Alle im Stapel anzeigen')).toHaveCount(0)
})

test('Stapel liegen in Stapeln: hinein, wieder zurück, und jeder lässt sich für sich ausblenden', async ({ page }) => {
  // a name of its own kind: the search forgives typos and would find what other tests add
  const { id } = await newPerson('Anna'), name = randomBytes(8).toString('hex'), d = await device()
  const feier = createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: `Feier ${name}` }, { key: 'date', label: 'Beginn', value: '2019-05-03T18:00' }])
  const fest = createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: `Fest ${name}` }, { key: 'date', label: 'Beginn', value: '2019-05-02' }, { key: 'date', label: 'Ende', value: '2019-05-04' }])
  setVal(d.doc, 'test', getThing(d.doc, feier)!, 'partOf', fest)
  await d.close()
  const taken = (value: string) => ({ dates: [{ id: 'd', label: 'Aufgenommen', value }] })
  for (const [i, when] of ['02T10:00', '02T10:20', '03T19:00', '03T19:30', '03T20:00', '09T10:00'].entries()) await newPhoto(`${name} ${i}`, [7, 50], undefined, undefined, taken(`2019-05-${when}`))
  await openApp(page, id, { view: 'photos', ui: { photoPage: 'all', filter: { query: '', tokens: [{ k: 'text', id: name }], categories: [], coreOnly: false, showOrgs: true } as never } })
  const pile = (of: string) => page.locator(`[data-pile="event:${of}"]`), photos = page.locator('[data-photo-grid] [data-media]')
  await expect(pile(fest).locator('.map-count')).toHaveText('5')
  await expect(photos).toHaveCount(1)
  await pile(fest).click()
  await expect(pile(feier).locator('.map-count')).toHaveText('3')
  await expect(photos).toHaveCount(2)
  // only this one is laid out flat, and one stays in it
  await page.getByRole('button', { name: /^Darstellung/ }).click()
  await page.getByRole('switch', { name: 'Stapel' }).click()
  await expect(photos).toHaveCount(5)
  await page.getByRole('switch', { name: 'Stapel' }).click()
  await expect(photos).toHaveCount(2)
  await page.keyboard.press('Escape')
  await pile(feier).click()
  await expect(photos).toHaveCount(3)
  for (const [there, count] of [[feier, 2], [fest, 1]] as const) {
    await page.getByRole('button', { name: /^Zurück/ }).first().click()
    await expect(pile(there)).toBeVisible()
    await expect(photos).toHaveCount(count)
  }
})
