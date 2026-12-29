import type { Page } from '@playwright/test'
import { expect, newPerson, openApp, test } from './app'

const finds = (page: Page) => page.getByRole('dialog', { name: 'Suchen' })
/** A finger that pulls down from the top of the window. */
const swipeDown = (page: Page) => finds(page).evaluate((el) => {
  const box = el.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + 8
  const send = (type: string, dy: number) => {
    const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y + dy })
    el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }))
  }
  send('touchstart', 0)
  for (const dy of [20, 60, 120]) send('touchmove', dy)
  send('touchend', 120)
})

test('Handy: Die Suche bleibt unten und geht auf drei Wegen zu, ohne den Text zu verlieren', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'am Computer stehen die Treffer ohne eigenen Dialog über dem Feld')
  const me = await newPerson('Mira'), other = await newPerson('Nora')
  await openApp(page, me.id, { view: 'contacts' })
  const field = page.locator('[data-search-field]').filter({ visible: true }), at = async () => (await field.boundingBox())!.y

  await field.click()
  await expect(finds(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Filter' })).toHaveCount(0)
  const low = (await page.evaluate(() => innerHeight)) - 80
  expect(await at()).toBeGreaterThan(low)
  // still small, so there is something beside it
  await page.touchscreen.tap(200, 100)
  await expect(finds(page)).toHaveCount(0)
  await field.click()
  await field.fill(other.name)
  await expect(finds(page).getByText(other.name).first()).toBeVisible()
  expect(await at()).toBeGreaterThan(low)

  const closed = async () => {
    await expect(finds(page)).toHaveCount(0)
    await expect(field).toHaveValue(other.name)
    await expect(field).not.toBeFocused()
  }
  await page.getByRole('button', { name: 'Suche schließen' }).click()
  await closed()
  await field.click()
  await expect(finds(page)).toBeVisible()
  await swipeDown(page)
  await closed()

  // what is chosen opens
  await field.click()
  await finds(page).getByRole('option', { name: other.name }).or(finds(page).getByRole('button', { name: other.name })).last().click()
  await expect(finds(page)).toHaveCount(0)
})

test('Das Suchfeld wächst mit dem Text bis zu drei Zeilen, und Enter sucht', async ({ page }) => {
  const me = await newPerson('Mira')
  await openApp(page, me.id, { view: 'contacts' })
  const field = page.locator('[data-search-field]').filter({ visible: true }), words = 'Personen 10 km um mich sortiert nach Namen '
  const height = () => field.evaluate((el) => el.clientHeight), scrolls = () => field.evaluate((el) => el.scrollHeight > el.clientHeight)
  await field.fill('Mira')
  expect(await height()).toBe(24)
  await field.fill(`${words}und Orte`)
  expect(await height()).toBeGreaterThan(24)
  expect(await scrolls()).toBe(false)
  await field.fill(words.repeat(8))
  expect(await height()).toBe(72)
  expect(await scrolls()).toBe(true)
  await field.fill('Mira')
  expect(await height()).toBe(24)
  await field.press('Enter')
  await expect(field).not.toBeFocused()
  // it became a chip in the field
  await expect(field).toHaveValue('')
})
