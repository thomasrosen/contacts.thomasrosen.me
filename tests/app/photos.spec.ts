import { randomBytes } from 'node:crypto'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { addPhotos, slowSending } from './photos'

test('Während Fotos hochgeladen werden, lässt sich ruhig scrollen', async ({ page }) => {
  const { id } = await newPerson('Anna')
  await openApp(page, id, { view: 'photos' })
  await slowSending(page, 150_000)
  await addPhotos(page, 50)
  await page.getByRole('button', { name: /^Alle/ }).click()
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
  await openApp(page, id, { view: 'photos' })
  await slowSending(page, 40_000)
  const names = await addPhotos(page, 4)
  await page.getByRole('button', { name: /^\d+ (Datei wird|Dateien werden) hochgeladen$/ }).click()
  const steps = page.locator('[data-slot=popover-content]')
  await expect(steps).toContainText(/Hochladen\s*\d \/ 4/)
  await expect(steps).toContainText(/Personen finden\s*noch \d/)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /^Alle/ }).click()
  await page.getByTitle(names[3]).first().click()
  await page.getByRole('button', { name: 'Wird hochgeladen' }).click()
  await expect(steps).toContainText(/Hochladen\s*(Kommt noch|\d+ %)/)
  await expect(steps).toContainText(/Personen finden\s*Kommt noch/)
  await expect(steps).toContainText(/Inhalt und Text erkennen\s*(Kommt noch|Am Computer)/)
})

test('Fast gleiche Fotos liegen auf einem Stapel, im offenen Foto wechselt man zwischen ihnen', async ({ page, isMobile }) => {
  const { id } = await newPerson('Anna'), code = (n: number) => randomBytes(n).toString('base64')
  const same = { dhash: code(32), seen: { print: code(48) }, geo: undefined }, name = newName()
  const one = await newPhoto(`${name} eins`, [7, 50], undefined, undefined, same), two = await newPhoto(`${name} zwei`, [7, 50], undefined, undefined, same)
  const more = { ...same, dhash: code(32), seen: { print: code(48) } }
  for (const n of ['drei', 'vier']) await newPhoto(`${name} ${n}`, [7, 50], undefined, undefined, more)
  await openApp(page, id, { view: 'photos', ui: { photoPage: 'all', photoInfo: true, filter: { query: '', tokens: [{ k: 'text', id: name }], categories: [], coreOnly: false, showOrgs: true, sort: 'name' } as never } })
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
