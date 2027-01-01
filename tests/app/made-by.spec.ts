import { EMPTY_FILTER } from '@/model/filter'
import { expect, newName, newPerson, openApp, reopenApp, test } from './app'
import { picture } from './photos'

test('Wer ein Foto hinzufügt, wird gefragt, ob es von ihm ist; wer dazukommt, findet es bei sich', async ({ page, isMobile }) => {
  const [me, other, shown] = [await newPerson('Otto'), await newPerson('Emil'), await newPerson('Lea')]
  const only = (id: string) => ({ filter: { ...EMPTY_FILTER, tokens: [{ k: 'thing' as const, id }] } })
  await openApp(page, me.id, { view: 'photos', ui: only(shown.id) })
  // the server has sent who it is: only then the photo is linked with them
  await expect(page.getByRole('button', { name: `${shown.name} entfernen` })).toBeAttached()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Fotos hinzufügen' }).click()
  const title = newName()
  await (await chooser).setFiles({ name: `${title}.png`, mimeType: 'image/png', buffer: picture(title, 600, 450).buffer })
  // the question waits in the list, with those about photos of other tests, and leads to the photo
  await page.getByRole('button', { name: /^\d+ Fragen?, wer Fotos gemacht hat$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: `Von ${me.name}?` }).click()
  if (isMobile) await page.getByRole('button', { name: 'Angaben' }).click()
  const made = page.locator('section', { hasText: 'Erstellt von' })
  await expect(made).toContainText(`Von ${me.name}?`)
  await made.getByRole('button', { name: 'Stimmt', exact: true }).click()
  await expect(made.getByRole('button', { name: `${me.name} als Urheber entfernen` })).toBeVisible()
  await made.getByRole('button', { name: 'Urheber hinzufügen' }).click()
  await page.keyboard.type(other.name)
  await page.getByRole('dialog').getByRole('button', { name: other.name }).click()
  await expect(made).toContainText(other.name)
  await expect(made).toContainText(me.name)

  await reopenApp(page, { ...only(other.id), openPhoto: '', history: [] })
  const found = page.locator('[data-photo-grid] [data-media]')
  await expect(found).toHaveCount(1)
  // made by Emil, but he is not on it
  const role = (label: string) => page.getByRole('menuitemradio', { name: label, exact: true }).click()
  const chip = page.getByTitle('Zu sehen oder erstellt')
  await chip.click()
  await role('Nur zu sehen')
  await expect(found).toHaveCount(0)
  await expect(chip).toContainText(`Mit ${other.name}`)
  await chip.click()
  await role('Nur erstellt')
  await expect(found).toHaveCount(1)
  await expect(chip).toContainText(`Von ${other.name}`)
})
