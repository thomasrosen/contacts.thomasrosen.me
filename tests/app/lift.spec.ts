import { EMPTY_FILTER } from '@/model/filter'
import { expect, newPerson, openApp, test } from './app'

/* What is held gets smaller at once, stands beside its menu while that is open, and goes back (src/components/lift.ts). */

test('Langes Drücken: gleich etwas kleiner, dann neben dem Menü, am alten Platz bleibt es blass', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'kein Finger')
  const { id, name } = await newPerson('Anna')
  await page.addInitScript(() => {
    const felt: unknown[] = []
    Object.assign(window, { felt })
    navigator.vibrate = (p) => felt.push(p) > 0
  })
  const felt = () => page.evaluate(() => (window as unknown as { felt: unknown[] }).felt.length)
  await openApp(page, id, { view: 'contacts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: name }] } } })
  const row = page.locator(`[data-picks=view] [data-pick="${id}"]`), lifted = page.locator('.lifted'), menu = page.locator('[data-slot=menu-content]')
  await expect(row).toBeVisible({ timeout: 20_000 })
  const box = (await row.boundingBox())!, at = { x: box.x + 100, y: box.y + box.height / 2 }
  const cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const width = async () => (await row.boundingBox())!.width

  // a finger that moves on scrolls: nothing stays small and no menu comes
  await touch('touchStart', at)
  await expect.poll(width).toBeLessThan(box.width - 2)
  await touch('touchMove', { x: at.x, y: at.y - 40 })
  await touch('touchEnd')
  await expect.poll(width).toBeCloseTo(box.width, 0)
  await expect(menu).toHaveCount(0)
  expect(await felt()).toBe(0)

  const now = (await row.boundingBox())!, y = now.y + now.height / 2
  await touch('touchStart', { x: at.x, y })
  await expect(menu).toBeVisible()
  await expect(lifted).toContainText(name)
  expect(await felt()).toBe(1)
  // it touches neither the menu nor is it far from it
  await expect.poll(async () => {
    const l = (await lifted.locator('> div').first().boundingBox())!, m = (await menu.boundingBox())!
    return Math.round(Math.max(m.y - l.y - l.height, l.y - m.y - m.height))
  }).toBe(8)
  expect(Number(await row.evaluate((el) => getComputedStyle(el).opacity))).toBeCloseTo(0.5, 2)
  expect(await width()).toBeCloseTo(box.width, 0)
  // letting go does not close it
  await touch('touchEnd')
  await page.waitForTimeout(300)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(lifted).toHaveCount(0)
  expect(await row.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
})
