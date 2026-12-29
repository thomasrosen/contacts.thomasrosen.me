import type { Page } from '@playwright/test'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { api } from './server'

/** A picture with something written on it, open. */
async function start(page: Page) {
  await page.setContent('<body style="margin:0;width:600px;height:400px;background:#fff;font:bold 40px sans-serif"><p style="position:absolute;left:60px;top:40px">Eintritt frei</p><p style="position:absolute;left:60px;top:200px">Garderobe</p><p style="position:absolute;left:60px;top:290px;transform:rotate(180deg)">Notausgang</p></body>')
  const written = (await page.locator('p').first().boundingBox())!
  const file = Buffer.from(await page.screenshot({ clip: { x: 0, y: 0, width: 360, height: 400 }, scale: 'css', type: 'jpeg' }))
  const id = await newPhoto(newName(), [7, 51], file as Buffer<ArrayBuffer>, { w: 360, h: 400 }, {}, 'image/jpeg')
  for (const px of [64, 400, 1600]) await page.request.put(`${api(`/media/${id}/preview/${px}`)}&w=360&h=400`, { data: file, headers: { 'content-type': 'image/jpeg' } })
  await openApp(page, (await newPerson('Otto')).id, { view: 'photos', ui: { openPhoto: id, photoList: [id] } })
  const first = page.locator('[data-words]', { hasText: 'Eintritt frei' }), second = page.locator('[data-words]', { hasText: 'Garderobe' })
  await expect(second).toBeAttached({ timeout: 30_000 })
  return { first, second, written }
}
const marked = (page: Page) => page.evaluate(() => getSelection()?.toString().trim())

test('Text in einem Foto lässt sich mit der Maus markieren', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const { first, second, written } = await start(page), a = (await first.boundingBox())!, b = (await second.boundingBox())!, photo = (await page.locator('[data-frame][data-now]').boundingBox())!
  // it lies where it is written
  expect((a.x + a.width / 2 - photo.x) / photo.width).toBeCloseTo((written.x + written.width / 2) / 360, 1)
  expect((a.y + a.height / 2 - photo.y) / photo.height).toBeCloseTo((written.y + written.height / 2) / 400, 1)
  await page.mouse.move(a.x + 1, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, (a.y + b.y) / 2, { steps: 8 })
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
  expect(await marked(page)).toBe('Eintritt frei\nGarderobe')
  // what stands on its head is marked from its own beginning
  const down = (await page.locator('[data-words]', { hasText: 'Notausgang' }).boundingBox())!
  await page.mouse.move(down.x + down.width - 1, down.y + down.height / 2)
  await page.mouse.down()
  await page.mouse.move(down.x + down.width * 0.4, down.y + down.height / 2, { steps: 8 })
  await page.mouse.up()
  expect(await marked(page)).toMatch(/^Notau/)
  // a double click marks a word instead of zooming in
  await page.mouse.click(5 + photo.x, 5 + photo.y)
  await first.dblclick({ position: { x: 10, y: a.height / 2 } })
  expect(await marked(page)).toBe('Eintritt')
  expect((await page.locator('[data-frame][data-now]').boundingBox())!.width).toBeCloseTo(photo.width, 0)
})

test('Am Handy lässt sich Text nach einem Tipp auf den Knopf markieren', async ({ page, isMobile }) => {
  test.skip(!isMobile)
  const { first } = await start(page), button = page.getByRole('button', { name: 'Text markieren' })
  await expect(first).toHaveCSS('pointer-events', 'none')
  await button.tap()
  await expect(first).toHaveCSS('pointer-events', 'auto')
  await expect(first).toHaveCSS('user-select', 'text')
  // a tap beside it ends it
  await page.touchscreen.tap(20, 300)
  await expect(button).toHaveAttribute('aria-pressed', 'false')
})
