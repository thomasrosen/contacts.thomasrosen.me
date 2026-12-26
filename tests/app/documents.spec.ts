import { readFile } from 'node:fs/promises'
import { getThing, propsOf, propValue } from '@/model/ops'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { device } from './server'

test('Dateien stehen alle zusammen, der Filter lässt Dateitypen weg; von einem Foto geht es zurück zu den Dateien und wieder vor', async ({ page }) => {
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
  await page.getByRole('switch', { name: 'Audio' }).click()
  await expect(sound).toHaveCount(0)
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(sound).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByText(`${name} Bild`).click()
  await expect(page.locator('[data-frame][data-now]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state)).toMatchObject({ mainView: 'documents', openPhoto: photo })
  const viewer = page.locator('[data-photo-viewer]')
  await viewer.getByRole('button', { name: 'Zurück zu Dateien' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: `Vor zu ${name} Bild` }).click()
  await expect(viewer).toBeVisible()
  // the same way with the keyboard, and after the app was loaded again
  await page.reload()
  await expect(page.locator('[data-frame][data-now]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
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

/** A sound file, 8 bit and one second long, as loud as `loud` says from its start (0) to its end (1). */
function wav(loud: (at: number) => number) {
  const rate = 8000, head = Buffer.alloc(44), sound = Buffer.from(Array.from({ length: rate }, (_, i) => 128 + Math.round(120 * loud(i / rate) * Math.sin(i / 3))))
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + rate, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write('data', 36)
  head.writeUInt32LE(rate, 40)
  return Buffer.concat([head, sound])
}

test('Eine Audiodatei zeigt ihren eigenen Ton', async ({ page }) => {
  const name = newName()
  await newPhoto(`${name} lauter`, [7, 51], wav((at) => at), { w: 0, h: 0 }, {}, 'audio/wav')
  await newPhoto(`${name} leiser`, [7, 51], wav((at) => 1 - at), { w: 0, h: 0 }, {}, 'audio/wav')
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  const bars = (which: string) => page.getByRole('button', { name: `${name} ${which}` }).locator('rect[rx]').evaluateAll((all) => all.map((bar) => Number(bar.getAttribute('height'))))
  await expect.poll(async () => { const b = await bars('lauter'); return b[0] < b[17] / 4 }, { timeout: 15000 }).toBe(true)
  await expect.poll(async () => { const b = await bars('leiser'); return b[17] < b[0] / 4 }, { timeout: 15000 }).toBe(true)
})

test('Ein Text wird geschrieben und an einer Stelle mit einer Notiz versehen, und beides ist nach dem Neuladen da und wird mit exportiert', async ({ page }, info) => {
  const name = newName()
  await newPhoto(name, [7, 51], Buffer.from('# Einkauf\n\nBrot und Käse'), { w: 0, h: 0 }, {}, 'text/markdown')
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  await page.getByText(name).first().click()
  const text = page.locator('.cm-content').first()
  await text.getByText('Brot und Käse').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' und Milch')
  await page.getByRole('button', { name: 'Notiz hinzufügen' }).first().click()
  await page.getByRole('textbox', { name: 'Notiz', exact: true }).last().fill('Hafermilch')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(text.getByRole('button', { name: 'Notiz', exact: true })).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(text).toContainText('Brot und Käse und Milch')
  await text.getByRole('button', { name: 'Notiz', exact: true }).click()
  await expect(page.getByText('Hafermilch').last()).toBeVisible()
  if (info.project.name === 'phone') return // there it is the menu of the device
  await page.keyboard.press('Escape')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Laden' }).first().click()])
  expect(await readFile((await file.path())!, 'utf8')).toMatch(/Brot und Käse und Milch%\{c\|[a-z0-9]{6}\|Hafermilch\}/)
})

test('In einer Tabelle wird eine Zelle geändert', async ({ page }) => {
  const name = newName()
  await newPhoto(name, [7, 51], Buffer.from('Name;Preis\nBrot;3\nMilch;2\n'), { w: 0, h: 0 }, {}, 'text/csv')
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  await page.getByText(name).first().click()
  await page.getByText('Milch', { exact: true }).last().dblclick()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('Hafer; milch')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Hafer; milch').last()).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(page.getByText('Hafer; milch').last()).toBeVisible()
  await expect(page.getByText('Brot', { exact: true }).last()).toBeVisible()
})

test('Eine Notiz an einer Person ist ein Dokument, und beides sagt dasselbe', async ({ page }, info) => {
  const { id, name } = await newPerson('Mira')
  await openApp(page, id)
  if (info.project.name === 'phone') await page.getByText(name).first().click()
  await page.getByRole('button', { name: 'Bearbeiten' }).last().click()
  await page.getByRole('button', { name: 'Notiz hinzufügen' }).filter({ hasText: 'Notiz', visible: true }).last().click()
  const box = page.getByRole('textbox', { name: 'Notiz', exact: true })
  // nothing is written: there is no note
  await page.getByRole('button', { name: 'Abbrechen' }).filter({ visible: true }).last().click()
  await expect(box).toHaveCount(0)
  await page.getByRole('button', { name: 'Notiz hinzufügen' }).filter({ hasText: 'Notiz', visible: true }).last().click()
  await box.fill('Baut Tele')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  // a click opens the document it is
  await page.locator('[data-note]').getByText('Baut Tele').filter({ visible: true }).first().click()
  const text = page.locator('.cm-content').first()
  await text.click()
  await page.keyboard.press('End')
  await page.keyboard.type('skope')
  await page.waitForTimeout(4000) // the server carries it over
  const d = await device(), notes = propsOf(getThing(d.doc, id), 'note').map(([, p]) => propValue(p))
  await d.close()
  expect(notes).toEqual(['Baut Teleskope'])
  await page.getByRole('button', { name: /^Zurück/ }).filter({ visible: true }).last().click()
  await expect(page.locator('[data-note]').filter({ visible: true }).first()).toContainText('Baut Teleskope')
})
