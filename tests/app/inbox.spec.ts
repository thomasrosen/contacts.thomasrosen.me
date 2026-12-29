import { randomBytes } from 'node:crypto'
import { expect, newName, newPerson, openApp, test } from './app'
import { picture } from './photos'

test('Dieselbe Datei unter zwei Namen ist eine; in den Benachrichtigungen geht der überflüssige Name weg', async ({ page }) => {
  const name = newName(), { id } = await newPerson('Anna'), same = { ...picture(`IMG_${randomBytes(2).readUInt16BE()}.png`) }
  await openApp(page, id, { view: 'photos', ui: { photoPage: 'all' } })
  const add = async (file: typeof same) => {
    await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('menuitem', { name: 'Fotos' }).click()
    await (await chooser).setFiles([file])
  }
  await add(same)
  await expect(page.getByTitle(same.name).first()).toBeVisible()
  await add({ ...same, name: `Strandfest ${name}.png` })

  // the number stands only in the menu
  const me = page.getByTitle(/Einstellungen$/).first()
  await me.click()
  const entry = page.getByRole('menuitem', { name: /^Benachrichtigungen/ })
  await expect(entry).toHaveText(/\d/)
  await entry.click()
  const box = page.getByRole('dialog', { name: 'Benachrichtigungen' })
  await expect(box.getByText(`Strandfest ${name}.png`).first()).toBeVisible()
  await box.getByRole('button', { name: `${same.name} löschen` }).last().click()
  await page.getByRole('button', { name: 'Löschen', exact: true }).click()
  await expect(box.getByRole('button', { name: `${same.name} löschen` })).toHaveCount(0)
  // what was done stays to be seen
  await box.getByRole('button', { name: 'Verlauf' }).click()
  await expect(box.getByText(/^Erledigt · Anna/).first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('after.png') })
})
