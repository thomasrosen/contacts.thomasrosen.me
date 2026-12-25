import { expect, newName, newPerson, newPhoto, openApp, test } from './app'

test('Dateien stehen alle zusammen, der Filter lässt Dateitypen weg; ein Foto öffnet sich in den Fotos', async ({ page }) => {
  const name = newName(), at: [number, number] = [7, 51], text = Buffer.from('Hallo'), none = { w: 0, h: 0 }
  await newPhoto(`${name} Zettel`, at, text, none, {}, 'text/plain')
  await newPhoto(`${name} Ton`, at, text, none, {}, 'audio/mp4')
  // as an older version of the app marked it
  const photo = await newPhoto(`${name} Bild`, at, undefined, undefined, { doc: true } as object)
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  const paper = page.getByText(`${name} Zettel`), sound = page.getByText(`${name} Ton`)
  await expect(paper).toBeVisible()
  await expect(sound).toBeVisible()
  await expect(page.getByText(`${name} Bild`)).toBeVisible()

  await page.getByRole('button', { name: 'Filter' }).click()
  await page.getByText('Aufnahmen', { exact: true }).click()
  await expect(sound).toHaveCount(0)
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(sound).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByText(`${name} Bild`).click()
  await expect(page.locator('[data-frame][data-now]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state)).toMatchObject({ mainView: 'photos', openPhoto: photo })
  // closed again, the photos are there; a step back leads to the files
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-photo-grid]')).toBeVisible()
  await expect(page.locator('[data-photo-viewer]')).toHaveCount(0)
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.getByRole('button', { name: /^Zurück/ }).first().click()
  await expect(paper).toBeVisible()
})

test('Von sehr vielen Dateien sind nur die zu sehenden da, und das Ende ist erreichbar', async ({ page }) => {
  const name = newName(), text = Buffer.from('Hallo')
  for (let i = 0; i < 90; i++) await newPhoto(`${name} ${i}.`, [7, 51], text, { w: 0, h: 0 }, { dates: [{ id: 'a', value: `19${String(i + 10)}-01-01` }] }, 'text/plain')
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents', ui: { filter: { query: '', categories: [], coreOnly: false, showOrgs: false, sort: 'name', tokens: [{ k: 'text', id: name }] } } })
  await expect(page.getByText(`${name} 89.`)).toBeVisible()
  await expect(page.getByText(`${name} 0.`)).toHaveCount(0)
  await page.getByText(`${name} 89.`).hover()
  await page.evaluate(() => { const el = [...document.querySelectorAll('div')].find((x) => x.className.includes?.('overflow-y-auto') && x.scrollHeight > x.clientHeight * 2)!; el.scrollTop = el.scrollHeight })
  await expect(page.getByText(`${name} 0.`)).toBeVisible()
})
