import { expect, newPerson, openApp, test } from './app'

test('Die App wechselt ihre Sprache', async ({ page }) => {
  await openApp(page, (await newPerson('Mira')).id, { view: 'contacts' })
  const choose = async (menu: string, item: string, language: string) => {
    await page.getByTitle(menu).first().click()
    await page.getByRole('menuitem', { name: item }).click()
    await page.getByRole('menuitemradio', { name: language, exact: true }).click()
  }
  await choose('Einstellungen', 'Sprache und Datum', 'English')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB')
  await choose('Settings', 'Language & Date', 'Deutsch')
  await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
})
