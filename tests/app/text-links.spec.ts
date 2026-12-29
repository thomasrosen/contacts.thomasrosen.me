import type { Page } from '@playwright/test'
import { OCR_VERSION } from '@/model/ocr'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { api } from './server'

/** A picture with these lines on it, read already. */
async function invitation(page: Page, lines: string[]) {
  await page.setContent(`<body style="margin:0;background:#fdf6e3;font:bold 22px sans-serif">${lines.map((l, i) => `<p style="position:absolute;margin:0;left:30px;top:${40 + i * 50}px;line-height:30px;white-space:pre" class="l">${l}</p>`).join('')}`)
  const wide = await page.locator('.l').evaluateAll((all) => all.map((x) => x.getBoundingClientRect().width))
  const file = Buffer.from(await page.screenshot({ clip: { x: 0, y: 0, width: 480, height: 400 }, scale: 'css', type: 'jpeg' })) as Buffer<ArrayBuffer>
  const id = await newPhoto(newName(), [7, 51], file, { w: 480, h: 400 }, { dates: [{ id: 'd', label: 'Aufgenommen', value: '2026-07-04T18:00' }] }, 'image/jpeg')
  for (const px of [64, 400, 1600]) await page.request.put(`${api(`/media/${id}/preview/${px}`)}&w=480&h=400`, { data: file, headers: { 'content-type': 'image/jpeg' } })
  const parts = lines.map((text, i) => ({ text, at: [6.25, 10 + i * 12.5, (wide[i] / 480) * 100, 7.5] }))
  await page.request.put(api(`/media/${id}/text`), { data: { by: OCR_VERSION, parts } })
  return id
}

test('Wer in einem Foto gelesen wird, ist verknüpft, und eine Vermutung lässt sich bestätigen', async ({ page }) => {
  const anna = await newPerson('Anna'), given = `Mia${newName()}`, mia = await newPerson(given)
  const id = await invitation(page, ['Einladung zum Sommerfest', anna.name, `und ${given}`, 'am 4.7.2026 um 15:42 Uhr', 'Tel. 030 5550199'])
  await openApp(page, mia.id, { view: 'photos', ui: { openPhoto: id, photoList: [id] } })
  await page.getByRole('button', { name: 'Angaben' }).first().click()
  await expect(page.getByText('Im Text genannt', { exact: true })).toBeAttached({ timeout: 20_000 })
  await page.getByText('Im Text genannt', { exact: true }).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Ist gemeint' }).click()
  await expect(page.getByRole('button', { name: 'Ist gemeint' })).toHaveCount(0)
  // the time written in it is another one than noted
  await page.getByRole('button', { name: 'Zeit übernehmen' }).click()
  await expect(page.getByText('15:42', { exact: false }).first()).toBeAttached()
  await expect(page.getByRole('button', { name: 'Zeit übernehmen' })).toHaveCount(0)
  // and their page shows the picture
  await page.locator('.fact-mark', { hasText: given }).first().click()
  await expect(page.getByText('Dokumente', { exact: true }).last()).toBeAttached()
})

test('Ein Protokoll verknüpft mit einem Knopf alle, die es nennt, auch andere Dokumente', async ({ page, isMobile }) => {
  test.skip(isMobile)
  const ben = await newPerson('Ben'), title = `Satzung ${newName()}`
  await newPhoto(title, [7, 52], Buffer.from('Paragraf 1'), { w: 0, h: 0 }, {}, 'text/markdown')
  const id = await newPhoto(`Protokoll ${newName()}`, [7, 52], Buffer.from(`# Treffen\n\n${ben.name} hat am 4.7.2026 die ${title} mitgebracht. Ben ruft an.`), { w: 0, h: 0 }, {}, 'text/markdown')
  await openApp(page, ben.id, { view: 'photos', ui: { openPhoto: id, photoList: [id] } })
  await page.getByRole('button', { name: 'Angaben' }).first().click()
  const all = page.getByRole('button', { name: 'Alle sicheren verknüpfen' })
  await expect(all).toBeAttached({ timeout: 20_000 })
  await all.click()
  await expect(all).toHaveCount(0)
  const mark = page.locator('.cm-content .fact-mark', { hasText: title })
  await expect(mark).toBeAttached()
  await mark.first().click()
  await expect(page.getByText('Kommt vor in', { exact: true })).toBeAttached()
})
