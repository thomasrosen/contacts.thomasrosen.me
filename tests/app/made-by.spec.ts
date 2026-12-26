import { EMPTY_FILTER } from '@/model/filter'
import { expect, newName, newPerson, openApp, reopenApp, test } from './app'
import { picture } from './photos'

test('Wer ein Foto hinzufügt, hat es gemacht; wer dazukommt, findet es bei sich', async ({ page }) => {
  const [me, other, shown] = [await newPerson('Otto'), await newPerson('Emil'), await newPerson('Lea')]
  const only = (id: string) => ({ filter: { ...EMPTY_FILTER, tokens: [{ k: 'thing' as const, id }] } })
  await openApp(page, me.id, { view: 'photos', ui: only(shown.id) })
  // the server has sent who it is: only then the photo is linked with them
  await expect(page.getByRole('button', { name: `${shown.name} entfernen` })).toBeAttached()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Fotos hinzufügen' }).click()
  const title = newName()
  await (await chooser).setFiles({ name: `${title}.png`, mimeType: 'image/png', buffer: picture(title, 600, 450).buffer })
  await page.locator('[data-photo-grid] [data-media]').click()
  const made = page.locator('section', { hasText: 'Erstellt von' })
  await expect(made).toContainText(me.name)
  await made.getByRole('button', { name: 'Urheber hinzufügen' }).click()
  await page.keyboard.type(other.name)
  await page.getByRole('dialog').getByRole('button', { name: other.name }).click()
  await expect(made).toContainText(other.name)
  await expect(made).toContainText(me.name)

  await reopenApp(page, { ...only(other.id), openPhoto: '', history: [] })
  await expect(page.locator('[data-photo-grid] [data-media]')).toHaveCount(1)
})
