import type { Page } from '@playwright/test'
import { expect, newPerson, openApp, test } from './app'

/* A day that is pressed long gets an event for all of it, open for editing (src/components/calendar/lib/use-hold.ts). */

const number = (d: string) => Date.parse(d) / 86_400_000
const at = (mode: 'month' | 'week' | 'day', day: string) => ({ view: 'events' as const, ui: { calendar: { mode, span: 'month' as const, day } } })
const title = (page: Page) => page.getByPlaceholder('Name, z. B. Geburtstag von Mara')
const held = (page: Page) => page.locator('.outline-dashed')
const back = (page: Page) => page.getByRole('button', { name: /^Zurück/ }).filter({ visible: true }).last().click()

/** A finger on the phone, else the mouse. */
async function pointer(page: Page, touch: boolean) {
  const cdp = await page.context().newCDPSession(page), send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  return {
    down: async (x: number, y: number) => void (touch ? await send('touchStart', { x, y }) : (await page.mouse.move(x, y), await page.mouse.down())),
    move: async (x: number, y: number) => void (touch ? await send('touchMove', { x, y }) : await page.mouse.move(x, y)),
    up: async () => void (touch ? await send('touchEnd') : await page.mouse.up()),
  }
}

test('Langes Drücken auf einen Tag im Monat: neuer ganztägiger Termin, gleich zum Bearbeiten', async ({ page, isMobile }) => {
  const { id, name } = await newPerson('Anna')
  await openApp(page, id, at('month', '2031-05-01'))
  const day = page.locator(`[data-slot=month-week] [data-day="${number('2031-05-14')}"]`), p = await pointer(page, isMobile)
  await expect(day).toBeVisible({ timeout: 20_000 })
  const box = (await day.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height - 12

  // moved away: nothing happens
  await p.down(x, y)
  await expect(held(page)).toHaveCount(1)
  await p.move(x, y + 30)
  await expect(held(page)).toHaveCount(0)
  await p.up()
  await page.waitForTimeout(300)
  await expect(title(page)).toHaveCount(0)

  await p.down(x, y)
  await expect(held(page)).toHaveCount(1)
  await p.up()
  await expect(title(page)).toBeFocused()
  // it is not given up while it is open
  await page.waitForTimeout(500)
  await title(page).fill(`Sommerfest ${name}`)
  if (isMobile) await back(page)
  await expect(page.locator('[data-slot=event-span]', { hasText: `Sommerfest ${name}` })).toBeVisible()
})

test('Langes Drücken auf den Namen eines Tages: bleibt der Termin leer, ist er danach wieder weg', async ({ page, isMobile }) => {
  const { id } = await newPerson('Ben')
  await openApp(page, id, at(isMobile ? 'day' : 'week', '2032-06-16'))
  const day = isMobile ? page.locator('[data-slot=week-strip] button').nth(3) : page.locator(`[data-slot=day-top][data-day="${number('2032-06-17')}"] button`), p = await pointer(page, isMobile)
  await expect(day).toBeVisible({ timeout: 20_000 })
  const box = (await day.boundingBox())!
  await p.down(box.x + box.width / 2, box.y + box.height / 2)
  await expect(held(page)).toHaveCount(1)
  await p.up()
  await expect(title(page)).toBeFocused()
  await expect(page.getByText('17. Juni 2032').first()).toBeVisible()
  const made = page.locator('[data-slot=event-span]', { hasText: 'Termin ohne Name' })
  await expect(made).toHaveCount(1)
  if (isMobile) await back(page)
  else await page.keyboard.press('Escape').then(() => page.keyboard.press('Escape'))
  await expect(title(page)).toHaveCount(0)
  await expect(made).toHaveCount(0)
})
