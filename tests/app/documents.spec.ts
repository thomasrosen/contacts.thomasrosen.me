import { expect, newName, newPerson, newPhoto, openApp, test } from './app'

test('Dokumente stehen alle zusammen, der Filter lässt Dateitypen weg; Fotos stehen woanders', async ({ page }) => {
  const name = newName(), at: [number, number] = [7, 51], text = Buffer.from('Hallo'), none = { w: 0, h: 0 }
  await newPhoto(`${name} Zettel`, at, text, none, {}, 'text/plain')
  await newPhoto(`${name} Ton`, at, text, none, {}, 'audio/mp4')
  // how an older version of the app put a picture with the documents
  await newPhoto(`${name} Bild`, at, undefined, undefined, { doc: true } as object)
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  const paper = page.getByText(`${name} Zettel`), sound = page.getByText(`${name} Ton`)
  await expect(paper).toBeVisible()
  await expect(sound).toBeVisible()
  await expect(page.getByText(`${name} Bild`)).toHaveCount(0)

  await page.getByRole('button', { name: 'Filter' }).click()
  await page.getByText('Aufnahmen', { exact: true }).click()
  await expect(sound).toHaveCount(0)
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(sound).toBeVisible()
})
