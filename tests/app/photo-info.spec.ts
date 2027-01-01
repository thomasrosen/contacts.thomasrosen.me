import type { Locator, Page } from '@playwright/test'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { picture } from './photos'

/** Real fingers, in steps like a hand; `fast`: let go while still moving. */
async function swipe(page: Page, from: [number, number], to: [number, number], fast = false) {
  const cdp = await page.context().newCDPSession(page), steps = fast ? 6 : 12
  const at = (i: number) => [{ x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) })
    await page.waitForTimeout(16)
  }
  if (!fast) await page.waitForTimeout(150)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const box = async (l: Locator) => (await l.boundingBox())!

test.describe('Angaben am Handy', () => {
  test.skip(({ isMobile }) => !isMobile)

  /** Two photos, the first one open. */
  const start = async (page: Page) => {
    const name = newName(), titles = [`${name} a`, `${name} b`]
    const ids: string[] = []
    for (const title of titles) ids.push(await newPhoto(title, [7, 51], picture(title, 600, 450).buffer, { w: 600, h: 450 }, { dates: [{ id: 'taken', label: 'Aufgenommen', value: '2026-12-25T15:56' }] }))
    await openApp(page, (await newPerson('Otto')).id, { view: 'photos', ui: { openPhoto: ids[0], photoList: ids } })
    const photo = page.locator('[data-frame][data-now]'), known = page.locator('[data-known]')
    await expect(photo.locator('img')).toBeVisible()
    return { ids, titles, photo, known, info: page.getByRole('button', { name: 'Angaben' }), high: page.viewportSize()!.height, wide: page.viewportSize()!.width }
  }

  test('Hochwischen holt die Angaben, Herunterziehen bringt das ganze Foto zurück', async ({ page }) => {
    const { photo, known, info, high, wide } = await start(page)
    const whole = await box(photo)
    await swipe(page, [200, high / 2], [200, high / 2 - 150])
    await expect(info).toHaveAttribute('aria-pressed', 'true')
    // the photo fills the room above, what is known starts below it
    await expect.poll(async () => Math.round((await box(known)).y / high * 100)).toBe(46)
    const up = await box(photo)
    expect(up.y).toBeLessThanOrEqual(1)
    expect(up.y + up.height).toBeGreaterThan(high * 0.45)
    expect(up.width).toBeGreaterThanOrEqual(wide)
    await expect(known.getByText('Freitag · 25. Dez. 2026 · 15:56')).toBeVisible()
    // the way back floats over everything
    await expect(page.getByRole('button', { name: /^Zurück zu/ })).toBeVisible()

    // one page: it scrolls, the photo with it
    await swipe(page, [200, high * 0.7], [200, high * 0.7 - 250])
    await expect.poll(async () => (await box(photo)).y).toBeLessThan(up.y - 100)
    await swipe(page, [200, high * 0.4], [200, high * 0.4 + 400])
    // back where it was; `up` was read while the photo still settled by a part of a pixel
    await expect.poll(async () => Math.abs((await box(photo)).y - up.y)).toBeLessThan(1)
    await expect(info).toHaveAttribute('aria-pressed', 'true')

    // from its top on a pull closes it
    await swipe(page, [200, high * 0.6], [200, high * 0.6 + 300])
    await expect(info).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => box(photo)).toEqual(whole)
    await expect(known).toHaveCount(0)
  })

  test('Ein kurzer Schwung reicht, ein kleines Stück ohne Schwung nicht', async ({ page }) => {
    const { photo, known, info, high } = await start(page)
    const whole = await box(photo)
    await swipe(page, [200, high / 2], [200, high / 2 - 60])
    await expect.poll(() => box(photo)).toEqual(whole)
    await expect(info).toHaveAttribute('aria-pressed', 'false')
    await swipe(page, [200, high / 2], [200, high / 2 - 90], true)
    await expect(info).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Math.round((await box(known)).y / high * 100)).toBe(46)
    // a flick down on the photo
    await swipe(page, [200, high * 0.2], [200, high * 0.2 + 90], true)
    await expect(info).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => box(photo)).toEqual(whole)
  })

  test('Zur Seite wischen blättert, die Angaben bleiben offen', async ({ page }) => {
    const { known, info, titles, high } = await start(page)
    await info.click()
    const title = known.locator('input').first()
    await expect(title).toHaveValue(titles[0])
    await expect.poll(async () => Math.round((await box(known)).y / high * 100)).toBe(46)
    await swipe(page, [320, high * 0.25], [60, high * 0.25])
    await expect(title).toHaveValue(titles[1])
    await expect(info).toHaveAttribute('aria-pressed', 'true')
    // a tap on the photo brings all of it back
    await page.waitForTimeout(500)
    await page.touchscreen.tap(200, high * 0.2)
    await expect(info).toHaveAttribute('aria-pressed', 'false')
    // and does not close the photo
    await expect(page.getByRole('button', { name: /^Zurück zu/ })).toBeVisible()
  })

  test('Wer auf dem Foto ist, öffnet sich darüber; geschlossen sind die Angaben wieder da', async ({ page }) => {
    const { known, info } = await start(page)
    const { name } = await newPerson('Emil')
    await info.click()
    await known.getByText('Person hinzufügen').click()
    await page.keyboard.type(name)
    await page.getByRole('dialog').getByRole('button', { name }).click()
    await known.getByRole('button', { name }).first().click()
    await expect(page.getByRole('dialog')).toContainText(name)
    await page.getByRole('button', { name: /^Zurück/ }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(info).toHaveAttribute('aria-pressed', 'true')
    await expect(known.getByText(name)).toBeVisible()
  })
})
