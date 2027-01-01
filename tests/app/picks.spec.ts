import { randomBytes } from 'node:crypto'
import type { Page } from '@playwright/test'
import { createEvent } from '@/model/events'
import { TAKEN } from '@/model/media'
import { createFact } from '@/model/facts'
import { createThing, getThing, setDate, setVal } from '@/model/ops'
import { KIND } from '@/model/schema'
import { EMPTY_FILTER } from '@/model/filter'
import { expect, newPerson, newPhoto, openApp, test } from './app'
import { device } from './server'

/* Choosing everywhere: whole things or text, stacks too, all with ⌘A, with ⌘ or Alt and a click (src/components/Picking.tsx). */

const picked = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('ui')!).state.picked ?? []) as string[])
const chosen = (page: Page) => page.locator('[data-picked]')
const marked = (page: Page) => page.evaluate(() => getSelection()!.toString())
/** nothing like the names of other tests: the search forgives typos */
const someName = () => `Fest${randomBytes(5).toString('hex')}`
const only = (name: string) => ({ ...EMPTY_FILTER, tokens: [{ k: 'text' as const, id: name }] })

/** Six photos of one day, which lie on a stack, and one of another one. */
async function photos(name: string) {
  for (let i = 0; i < 6; i++) await newPhoto(`${name} Fest ${i}`, [7, 50], undefined, undefined, { dates: [{ id: 'taken', label: TAKEN, value: `2024-07-05T1${i}:00` }] })
  await newPhoto(`${name} Garten`, [7, 50], undefined, undefined, { dates: [{ id: 'taken', label: TAKEN, value: '2022-03-05T12:00' }] })
}

test('Ein Rechteck nimmt ganze Stapel mit, Klick mit Steuerung nimmt sie heraus, Klick mit Alt öffnet das Menü', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const name = someName(), { id } = await newPerson('Anna')
  await photos(name)
  await openApp(page, id, { files: true, ui: { filter: only(name) } })
  const stack = page.locator('[data-pick=""]').first(), single = page.getByText(`${name} Garten`)
  await expect(stack).toBeVisible({ timeout: 20_000 })
  await expect(single).toBeVisible()
  const view = (await page.locator('[data-picks=view]').boundingBox())!, box = (await stack.boundingBox())!, other = (await single.boundingBox())!
  const end = { x: Math.max(box.x + box.width, other.x + other.width) + 30, y: Math.max(box.y + box.height, other.y + other.height) + 40 }
  await page.mouse.move(end.x, end.y)
  await page.mouse.down()
  await page.mouse.move(view.x + 40, end.y - 60, { steps: 4 })
  await page.mouse.move(view.x + 4, Math.min(box.y, other.y) + 8, { steps: 4 })
  await expect(page.locator('[data-slot=choosing]')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('[data-slot=choosing]')).toBeHidden()
  // the menu comes only with a click on how much it is, for all seven, and no word was marked on the way
  const count = page.getByRole('button', { name: '7 ausgewählt' })
  await expect(count).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await count.click()
  await expect(page.getByRole('menuitem', { name: 'Bereiche', exact: true })).toBeVisible()
  expect(await marked(page)).toBe('')
  await expect(chosen(page)).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  // for a moment after a menu closed, clicks do nothing (PersonActions.tsx)
  await page.waitForTimeout(500)

  await stack.click({ modifiers: ['Control'] })
  await expect(chosen(page)).toHaveCount(1)
  await stack.click({ modifiers: ['Control'] })
  await expect(chosen(page)).toHaveCount(2)
  await stack.click({ modifiers: ['Alt'] })
  await expect(page.getByRole('menuitem', { name: 'Bereiche', exact: true })).toBeVisible()
  // nothing was opened by any of it
  await expect(stack).toBeVisible()
})

test('Command A und Steuerung A wählen alles in der Ansicht unter dem Zeiger, auch was nicht zu sehen ist', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const name = someName(), d = await device(), people: string[] = []
  for (let i = 0; i < 40; i++) people.push(createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: `Nr${i}` }, { key: 'familyName', value: name }]))
  const party = createEvent(d.doc, 'test'), event = getThing(d.doc, party)!
  setVal(d.doc, 'test', event, 'title', `Sommerfest ${name}`)
  setDate(d.doc, 'test', event, 'start', '2024-07-05')
  await d.close()
  await openApp(page, people[0], { ui: { filter: only(name), grids: { contacts: { sort: { by: 'name', desc: false }, parts: ['person', 'event'] } } } })
  const list = page.locator('[data-picks=view]')
  await expect(list.getByText(`Nr0 ${name}`)).toBeVisible()
  await list.hover()
  // the frame around the list shows only when the key is held
  await page.keyboard.down('Meta')
  const frame = page.locator('[data-slot=area-frame][data-on]')
  await expect(frame).toBeVisible()
  const around = (await frame.boundingBox())!, box = (await list.boundingBox())!
  expect(Math.abs(around.x - box.x)).toBeLessThan(12)
  expect(around.width).toBeLessThanOrEqual(box.width)
  await page.keyboard.press('a')
  await page.keyboard.up('Meta')
  await expect(frame).toHaveCount(0)
  await expect.poll(async () => (await picked(page)).length).toBe(41)
  expect(await picked(page)).toEqual(expect.arrayContaining([...people, party]))
  expect(await marked(page)).toBe('')
  // no word of it can be marked, not even with the whole page
  await page.keyboard.press('Escape')
  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector('[data-picks=view]')!))
  expect(await marked(page)).toBe('')
})

test('Ein offenes Menü bleibt offen, wenn auf einem anderen Gerät jemand dazukommt und die Zeilen weiterrutschen', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const ben = await newPerson('Ben')
  await openApp(page, (await newPerson('Mira')).id, { ui: { grids: { contacts: { sort: { by: 'created', desc: true } } } } })
  const list = page.locator('[data-picks=view]'), entry = page.getByRole('menuitem', { name: 'Bereiche', exact: true })
  await list.getByText(ben.name).click({ button: 'right' })
  await expect(entry).toBeVisible()
  const anna = await newPerson('Anna')
  await expect(list.getByText(anna.name)).toBeVisible()
  await entry.click()
  await expect(page.getByRole('menuitem', { name: 'Neuer Bereich' })).toBeVisible()
})

test('Eine Auswahl im Text bleibt im Text und wird als Markdown kopiert, mit Verweis auf die Person', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const name = someName(), anna = await newPerson('Anna', name)
  await newPhoto(name, [7, 51], Buffer.from(`# ${name}\n\n## Zubereitung\n\n1. @{${anna.id}|${anna.name}} mag Marmelade\n`), { w: 0, h: 0 }, { labels: ['org-category-recipe'] }, 'text/markdown')
  await openApp(page, anna.id, { view: 'recipes' })
  await page.locator('button[data-pick]').filter({ hasText: name }).click()
  const text = page.locator('.select-text').filter({ hasText: 'mag Marmelade' }).last()
  await expect(text).toBeVisible()
  await page.evaluate(() => document.addEventListener('copy', (e) => ((globalThis as unknown as { copied?: string }).copied = e.clipboardData!.getData('text/plain'))))
  // where the words end, not their line
  const box = await text.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const r = [...range.getClientRects()].filter((x) => x.width > 1).at(-1)!
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }), { x: left } = (await text.boundingBox())!
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2)
  await page.mouse.down()
  // beyond the text: nothing else is marked or chosen
  await page.mouse.move(left - 60, box.y + 5, { steps: 6 })
  await expect(page.locator('[data-slot=choosing]').filter({ visible: true })).toHaveCount(0)
  await page.mouse.up()
  await expect(chosen(page)).toHaveCount(0)
  await page.keyboard.press('Control+c')
  expect((await page.evaluate(() => (globalThis as unknown as { copied?: string }).copied))!.trim()).toMatch(new RegExp(`@\\{${anna.id}(\\|${anna.name})?\\} mag Marmelade$`))
})

test('Der Satz eines Fakts lässt sich nicht markieren, Ziehen wählt den ganzen Fakt aus', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const anna = await newPerson('Anna', someName()), d = await device()
  const fact = createFact(d.doc, 'test', { text: `${anna.name} mag Marmelade`, about: [anna.id] })
  await d.close()
  await openApp(page, anna.id, { view: 'facts', ui: { filter: only(anna.name) } })
  const box = (await page.locator(`[data-fact="${fact}"] p`).boundingBox())!
  await page.mouse.move(box.x + box.width + 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 20, box.y + box.height / 2 + 4, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => picked(page)).toContain(fact)
  expect(await marked(page)).toBe('')
})
