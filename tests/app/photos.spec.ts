import { expect, newPerson, openApp, test } from './app'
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
