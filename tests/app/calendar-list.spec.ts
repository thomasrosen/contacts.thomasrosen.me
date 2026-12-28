import type { Page } from '@playwright/test'
import { createEvent } from '@/model/events'
import { createFact } from '@/model/facts'
import { getThing, setDate, setVal } from '@/model/ops'
import { expect, newName, newPerson, openApp, test } from './app'
import { device } from './server'

const LIST = { calendar: { mode: 'list' as const, span: 'month' as const, day: '' } }

test('Die Terminliste beginnt bei heute und geht in beide Richtungen weiter, ohne zu springen', async ({ page }) => {
  // the people of all other tests have birthdays in every year, so the way back is long
  test.setTimeout(90_000)
  const me = await newPerson('Mira'), mark = newName(), y = new Date().getFullYear()
  const d = await device()
  for (const [title, start] of [[`Früher ${mark}`, `${y - 30}-05-03`], [`Damals ${mark}`, `${y - 1}-02-03`], [`Bald ${mark}`, `${y + 1}-02-03`]]) {
    const event = getThing(d.doc, createEvent(d.doc, me.id))!
    setVal(d.doc, me.id, event, 'title', title)
    setDate(d.doc, me.id, event, 'start', start)
  }
  createFact(d.doc, me.id, { text: `Umzug Anfang ${y + 1} ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'events', ui: LIST })
  const today = page.getByRole('separator', { name: /^Heute, / }), box = today.locator('xpath=ancestor::*[contains(@class,"overflow-y-auto")]')
  await expect(today).toBeInViewport()

  // the fact stands under each month it is about
  const month = (iso: string) => page.locator(`[data-month="${iso}"]`)
  for (const m of ['01', '02', '03']) await expect(month(`${y + 1}-${m}`).getByText(mark).first()).toBeAttached()

  // the past is above
  const place = (page: Page, text: string) => page.getByText(text).first().evaluate((el) => el.getBoundingClientRect().top)
  expect(await place(page, `Damals ${mark}`)).toBeLessThan(await place(page, `Bald ${mark}`))

  // what is seen stays where it is while years are put above it
  let from = await firstYear(page)
  for (let i = 0; i < 300 && !(await page.getByText(`Früher ${mark}`).count()); i++) {
    const jumped = await box.evaluate(async (el) => {
      const mid = [...el.querySelectorAll('[data-month]')].find((x) => x.getBoundingClientRect().bottom > 200)!, before = mid.getBoundingClientRect().top
      el.scrollTop -= 1000
      await new Promise((r) => setTimeout(r, 60))
      return Math.round(mid.getBoundingClientRect().top - before - 1000)
    })
    expect(Math.abs(jumped)).toBeLessThanOrEqual(2)
    from = Math.min(from, await firstYear(page))
  }
  await expect(page.getByText(`Früher ${mark}`)).toBeAttached()
  expect(from).toBeLessThanOrEqual(y - 30)
  await page.getByRole('button', { name: 'Heute', exact: true }).click()
  await expect(today).toBeInViewport()
})
const firstYear = (page: Page) => page.locator('[data-year]').first().evaluate((el) => Number((el as HTMLElement).dataset.year))
