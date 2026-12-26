import { expect, newName, newPerson, newPhoto, openApp, test } from './app'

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
