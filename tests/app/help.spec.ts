import { expect, newName, newPerson, newPhoto, openApp, test } from './app'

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

test('Beim Schreiben öffnet sich die Hilfe und bleibt offen, danach geht es an derselben Stelle weiter', async ({ page }) => {
  const name = newName()
  await newPhoto(name, [7, 51], Buffer.from('Brot und Käse'), { w: 0, h: 0 }, {}, 'text/markdown')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } } } })
  await page.getByText(name).first().click()
  const text = page.locator('.cm-content').first(), help = page.getByRole('dialog', { name: 'Texte', exact: true }), done = page.getByRole('button', { name: 'Fertig', exact: true })
  await text.getByText('Brot und Käse').click()
  await page.keyboard.press('End')
  await page.getByRole('button', { name: 'Alle Zeichen zeigen' }).click()
  await page.getByRole('button', { name: 'Hilfe: Texte' }).click()
  // it takes the focus from the text, which must not close it
  await expect(help).toBeVisible()
  await page.waitForTimeout(600)
  await expect(help).toBeVisible()
  await help.getByRole('button', { name: 'Schließen' }).click()
  await expect(help).toBeHidden()
  await expect(done).toBeVisible()
  await page.keyboard.type(' und Milch')
  await expect(text).toContainText('Brot und Käse und Milch')
})
