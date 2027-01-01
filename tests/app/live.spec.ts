import { expect, newPerson, openApp, test } from './app'
import { account } from './server'

test('switched on, the app writes down where the device is, on larger moves only, and the own page shows one line for all', async ({ page, context }) => {
  // only the account that is signed in is where the device is
  const me = await newPerson('Mira'), mail = `${me.id}@example.org`
  await account(me.id, me.name, mail)
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 52.52, longitude: 13.405, accuracy: 10 })
  const asked: string[] = []
  await page.route('**/api/geo/reverse?*', (route) => {
    const at = new URL(route.request().url()).searchParams.get('lat')!
    asked.push(at)
    return route.fulfill({ json: { address: { house_number: at.startsWith('52.52') ? '1' : '7', road: 'Musterstraße', postcode: '10115', city: 'Berlin', country_code: 'de' } } })
  })
  await page.clock.install()
  await openApp(page, me.id, { mail, open: { kind: 'things', ids: [me.id] } })
  const line = page.getByRole('button', { name: /Live Location/ })
  await expect(page.getByRole('heading', { name: me.name }).or(page.getByText(me.name)).first()).toBeVisible()
  await page.clock.runFor(60_000)
  // off at first: nobody is asked where they are
  expect(asked).toEqual([])
  await expect(line).toHaveCount(0)

  await page.getByTitle(/ · Einstellungen$/).first().click()
  const toggle = page.getByRole('menuitemcheckbox', { name: /Live-Standort/ })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect.poll(() => asked.length).toBe(1)
  await page.keyboard.press('Escape')
  await expect(line).toContainText('Berlin')
  await expect(page.getByText('Musterstraße')).toHaveCount(0)

  // some steps are no move, a street further is one
  await context.setGeolocation({ latitude: 52.5205, longitude: 13.405, accuracy: 10 })
  await page.clock.runFor(6 * 60_000)
  expect(asked).toHaveLength(1)
  await context.setGeolocation({ latitude: 52.53, longitude: 13.405, accuracy: 10 })
  await page.clock.runFor(6 * 60_000)
  await expect(line).toContainText('2')
  await line.click()
  await expect(page.getByText('Musterstraße 7')).toBeVisible()
  await expect(page.getByText('Musterstraße 1')).toBeVisible()
})
