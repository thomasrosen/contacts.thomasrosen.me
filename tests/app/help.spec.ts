import { expect, newPerson, openApp, test } from './app'

/* The help over all else (src/components/Help.tsx): what it was opened from stays open. Over a menu: areas.spec.ts. */

test('Die Hilfe öffnet sich über Suche und Darstellung, und beide bleiben offen', async ({ page, isMobile }) => {
  const { id } = await newPerson('Mira')
  await openApp(page, id)
  const row = page.getByRole('button', { name: 'Hilfe', exact: true }), views = page.getByRole('dialog', { name: 'Ansichten' }), search = page.getByRole('dialog', { name: 'So funktioniert die Suche' })
  await page.getByRole('button', { name: /^Darstellung/ }).first().click()
  await row.click()
  await views.getByRole('button', { name: 'Schließen' }).click()
  await expect(views).toBeHidden()
  await expect(row).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(row).toBeHidden()

  await page.locator('[data-search-field]').last().click()
  await row.click()
  // a click in it is none beside the search
  await search.getByRole('heading', { name: 'Zeichen' }).click()
  await search.getByRole('button', { name: 'Schließen' }).click()
  await expect(search).toBeHidden()
  await expect(row).toBeVisible()
  if (isMobile) return
  await row.click()
  await expect(search).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  await expect(row).toBeVisible()
})
