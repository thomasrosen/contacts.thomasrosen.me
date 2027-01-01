import type { Page } from '@playwright/test'
import { addLink, createThing, UNSET_CATEGORY } from '@/model/ops'
import { KIND } from '@/model/schema'
import { expect, newFamily, newPerson, openApp, test } from './app'
import { device } from './server'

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

test('Das Suchfeld wächst mit Filtern und Text bis zu acht Zeilen, und Enter sucht', async ({ page }) => {
  const me = await newPerson('Mira')
  await openApp(page, me.id, { view: 'contacts' })
  const field = page.locator('[data-search-field]').filter({ visible: true }), words = 'Personen 10 km um mich sortiert nach Namen '
  const height = () => field.evaluate((el) => (el.closest('label') as HTMLElement).offsetHeight)
  await field.fill('Mira')
  expect(await height()).toBe(48)
  await field.fill(words.repeat(2))
  expect(await height()).toBeGreaterThan(48)
  await field.fill(words.repeat(20))
  expect(await height()).toBe(48 + 7 * 24)
  await field.fill('Mira')
  expect(await height()).toBe(48)
  await field.press('Enter')
  await expect(field).not.toBeFocused()

  // now a chip in the field, and the text begins right behind it
  await expect(field).toHaveValue('')
  const starts = () => field.evaluate((el) => ({ right: parseFloat(getComputedStyle(el).textIndent), down: parseFloat(getComputedStyle(el).paddingTop) }))
  await field.fill('Nora')
  const at = await starts()
  expect(at.right).toBeGreaterThan(40)
  expect(at.down).toBe(0)
  expect(await height()).toBe(48)
  // a first word that does not fit behind it begins a line of its own
  await field.fill('Donaudampfschifffahrtsgesellschaftskapitänsmütze')
  expect(await starts()).toEqual({ right: 0, down: 24 })
  await field.fill('')
  await field.press('Backspace')
  expect(await starts()).toEqual({ right: 0, down: 0 })
})

test('Im leeren Suchfeld steht, wonach sich filtern lässt; ein Tipp setzt es hinein', async ({ page }) => {
  const { id, name } = await newFamily()
  await openApp(page, id, { view: 'contacts' })
  const field = page.locator('[data-search-field]').filter({ visible: true })
  await field.click()
  await page.getByRole('button', { name: /^Organisationen/ }).click()
  await expect(page.getByRole('button', { name: 'Organisationen entfernen' })).toBeVisible()
  // now it would change nothing any more
  await expect(page.locator('[data-find]').filter({ hasText: 'Personen' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0)
  await field.press('Backspace')
  await expect(page.getByRole('button', { name: 'Organisationen entfernen' })).toHaveCount(0)

  // while one types, all filters are one tap away in a dropdown, and what is found stays
  await field.fill(name)
  await page.getByRole('button', { name: 'Weitere Filter' }).click()
  await expect(page.getByRole('menuitem', { name: /^Organisationen/ })).toBeVisible()
  await expect(page.locator('[data-slot=menu-content]')).toHaveCount(1)
  // only the dropdown closes, and one types on
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Alle Treffer' })).toBeVisible()
  await expect(field).toBeFocused()
})

test('Eine Liste auf einer Seite hat neben dem Sortieren ihre eigene Suche', async ({ page }) => {
  const { id, family } = await newFamily(), d = await device()
  const friends = ['Rosa', 'Tilda', 'Nele'].map((given) => createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: given }, { key: 'familyName', value: family }]))
  // two she knows, and one of whom nobody said how
  for (const [i, friend] of friends.entries()) addLink(d.doc, 'test', id, friend, i < 2 ? 'knows' : UNSET_CATEGORY, 'both')
  await d.close()
  await openApp(page, id, { open: { kind: 'things', ids: [id] } })
  const list = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Freunde und weitere Verbindungen/ }) }).last(), row = (given: string) => list.getByText(`${given} ${family}`)
  // her mother stands with the family
  await expect(row('Nele')).toBeVisible()
  await expect(row('Maria')).toHaveCount(0)
  await list.getByRole('button', { name: 'Liste durchsuchen' }).click()
  const field = list.getByRole('textbox', { name: 'Liste durchsuchen' })
  await expect(field).toBeFocused()
  await page.locator('[data-slot=popover-content] [data-find] button').filter({ hasText: '2' }).click()
  await expect(row('Nele')).toHaveCount(0)
  await expect(row('Tilda')).toBeVisible()
  await field.fill('rosa')
  await expect(row('Rosa')).toBeVisible()
  await expect(row('Tilda')).toHaveCount(0)
  await list.getByRole('button', { name: 'Suche schließen' }).click()
  await expect(row('Nele')).toBeVisible()
})

test('Suche und eigenes Bild liegen über allem, auch über einem offenen Fenster, und führen von dort weg', async ({ page }) => {
  const me = await newPerson('Mira'), other = await newPerson('Nora')
  await openApp(page, me.id, { view: 'contacts' })
  const layer = page.locator('[data-top-layer]'), field = layer.locator('[data-search-field]'), picture = layer.locator('[data-slot=dropdown-menu-trigger][title*=Einstellungen]')
  const onTop = () => expect.poll(() => layer.evaluate((el) => ['[data-search-field]', '[data-slot=dropdown-menu-trigger][title*=Einstellungen]'].every((what) => {
    const { x, y, width, height } = el.querySelector(what)!.getBoundingClientRect()
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  }))).toBe(true)
  await onTop()
  const online = page.getByRole('dialog', { name: 'Online' }), sync = page.getByRole('dialog', { name: 'Synchronisierung' })
  await picture.click()
  await page.getByRole('menuitem', { name: 'Online' }).click()
  await expect(online).toBeVisible()
  await onTop()

  // the menu opens above the dialog, and what is chosen there takes its place
  await picture.click()
  await page.getByRole('menuitem', { name: 'Synchron' }).click()
  await expect(sync).toBeVisible()
  await expect(online).toHaveCount(0)
  await onTop()

  // so does what is found
  await field.fill(other.name)
  await expect(sync).toBeVisible()
  await layer.getByRole('button', { name: other.name }).last().click()
  await expect(sync).toHaveCount(0)
  await expect(page.locator('[data-picks=panel]').getByText(other.name).first()).toBeVisible()
  await onTop()
})
