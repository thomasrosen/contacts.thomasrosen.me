import type { Page } from '@playwright/test'
import type { MainView } from '@/context'
import { addProp, createThing, getThing, liveThings, displayName, propsOf, setVal, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { asAnybody, expect, newFamily, newName, newPerson, openApp, test } from './app'
import { device, MAIL, PASSWORD } from './server'

/** Everybody another device knows. */
async function everybody() {
  const d = await device()
  const names = liveThings(d.doc, KIND.person).map(([, t]) => displayName(t))
  await d.close()
  return names
}

async function addYourself(page: Page, given: string, family: string) {
  await page.getByRole('button', { name: /mich anlegen/ }).click()
  await page.getByPlaceholder('Vorname').fill(given)
  await page.getByPlaceholder('Nachname').fill(family)
  const add = page.getByRole('button', { name: /Anlegen/ })
  await add.click()
  // one's own card is open for editing now, with the same fields
  await expect(add).toBeHidden()
}

test('Ein falsches Passwort kommt nicht hinein, mit dem richtigen legt man sich an', async ({ page }) => {
  const family = newName()
  await asAnybody(page)
  await page.goto('/')
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Los', exact: true }).click()
  await expect(page.getByText('E-Mail-Adresse fehlt')).toBeVisible()
  await page.getByLabel('E-Mail').fill(MAIL)
  await page.locator('input[type=password]').fill('falsch')
  await page.getByRole('button', { name: 'Los', exact: true }).click()
  await expect(page.getByText('E-Mail-Adresse oder Passwort falsch.')).toBeVisible()

  await page.locator('input[type=password]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Los', exact: true }).click()
  await addYourself(page, 'Clara', family)
  await expect.poll(everybody).toContain(`Clara ${family}`)
})

const VIEWS: MainView[] = ['contacts', 'graph', 'map', 'stats', 'tree', 'orgs', 'events', 'tasks', 'photos', 'documents', 'recipes', 'notes', 'facts', 'topics', 'search']
for (const view of VIEWS)
  test(`Die Ansicht „${view}“ geht auf`, async ({ page }) => {
    const { id } = await newFamily()
    await openApp(page, id, { view })
    await expect(page.getByRole('button').first()).toBeVisible()
    await page.waitForTimeout(1500) // drawn and left alone for a moment; crashes are noticed by themselves
    await expect(page.getByText(/^Noch keine (Kontakte|Familien|Organigramme)/)).toHaveCount(0)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mainView)).toBe(view)
  })

test('Die Seite einer Person zeigt, was ein anderes Gerät ändert', async ({ page }) => {
  const { id, name } = await newPerson('Anna')
  await openApp(page, id, { open: { kind: 'things', ids: [id] } })
  await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible()

  const d = await device()
  setVal(d.doc, 'test', getThing(d.doc, id)!, 'givenName', 'Annabell')
  await d.close()
  await expect(page.getByText(name.replace('Anna', 'Annabell')).filter({ visible: true }).first()).toBeVisible()
})

test('Ohne Internet geht die App auf und zeigt die Kontakte', async ({ page, context }) => {
  const { id, name } = await newPerson('Anna')
  const shown = () => page.getByText(name).filter({ visible: true }).first()
  await openApp(page, id, { open: { kind: 'things', ids: [id] } })
  await expect(shown()).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload() // from now on the service worker answers
  await expect(shown()).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  await expect(shown()).toBeVisible()

  // what others do meanwhile arrives when it is back
  const d = await device()
  setVal(d.doc, 'test', getThing(d.doc, id)!, 'givenName', 'Annabell')
  expect(val(getThing(d.doc, id), 'givenName')).toBe('Annabell')
  await d.close()
  await expect(shown()).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByText(name.replace('Anna', 'Annabell')).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })
})

test('Was man ohne Internet anlegt, bekommen die anderen später', async ({ page, context }) => {
  const family = newName()
  await openApp(page, '')
  await expect(page.getByRole('button', { name: /mich anlegen/ })).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await context.setOffline(true)
  await page.reload()
  await addYourself(page, 'Clara', family)
  expect(await everybody()).not.toContain(`Clara ${family}`)

  await page.reload() // it is kept on the device
  await context.setOffline(false)
  await expect.poll(everybody, { timeout: 15_000 }).toContain(`Clara ${family}`)
})

test('Beim Tippen bleiben die Leerzeichen zwischen den Wörtern', async ({ page }) => {
  const d = await device()
  const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: newName() }])
  const t = getThing(d.doc, id)!
  const adr = addProp(d.doc, 'test', t, 'adr', { label: 'Privat' }) // still empty, so it is open for editing
  const date = addProp(d.doc, 'test', t, 'date', { value: '2020-05-01' })
  await d.close()
  const saved = async (prop: string, field: string) => {
    const d = await device()
    const value = new Map(propsOf(getThing(d.doc, id)!)).get(prop)?.get(field)
    await d.close()
    return value
  }
  await openApp(page, id)
  await page.getByRole('button', { name: /Meine Karte/ }).click()
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).filter({ visible: true }).first().click()

  const street = page.getByRole('combobox', { name: 'Straße' })
  await street.pressSequentially('Am Alten Markt')
  await street.locator('..').getByTitle('Notiz', { exact: true }).click()
  const comment = page.getByPlaceholder('Notiz, z. B. „ungefähr“')
  await comment.pressSequentially('In der Nähe vom Platz ')
  await expect(comment).toHaveValue('In der Nähe vom Platz ')
  await comment.blur()
  await expect(comment).toHaveValue('In der Nähe vom Platz')

  // the page next to it shows the date too, only the panel can change it
  await page.getByRole('button', { name: /1\. Mai 2020/, disabled: false }).click()
  await page.getByPlaceholder('Was war da?').pressSequentially('Umzug nach Berlin')

  await expect.poll(() => saved(adr, 'street')).toBe('Am Alten Markt')
  await expect.poll(() => saved(adr, 'streetComment')).toBe('In der Nähe vom Platz')
  await expect.poll(() => saved(date, 'label')).toBe('Umzug nach Berlin')
})

test('Eine Organisation wird ein Ort und wieder eine Organisation, mit allem, was sie hatte', async ({ page }) => {
  const me = await newPerson('Max'), d = await device(), name = `Café ${newName()}`
  const id = createThing(d.doc, 'test', KIND.org, [{ key: 'name', value: name }, { key: 'tel', value: '+49 30 23125001' }, { key: 'adr', extra: { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', country: 'DE' } }])
  await d.close()
  await openApp(page, me.id, { ui: { page: { kind: 'things', ids: [id] } } })
  const type = page.locator('[data-type-picker]'), pick = async (to: string) => (await type.click(), page.getByRole('menuitemradio', { name: to, exact: true }).click())
  await expect(type).toHaveText('Organisation')
  await pick('Ort')
  await expect(type).toHaveText('Ort')
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.getByText('+49 30 23125001')).toHaveCount(0)
  for (const to of ['Ding', 'Termin', 'Person', 'Organisation']) {
    await pick(to)
    await expect(type).toHaveText(to)
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.getByText('+49 30 23125001')).toBeVisible()
})
