import type { Media } from '@/model/media'
import { expect, newName, newPerson, openApp, test } from './app'
import { api } from './server'

test('Eine Datei, die nicht durchkommt, hält die anderen nicht auf; die Übersicht sagt, warum, und ein neuer Versuch schickt sie', async ({ page, request }) => {
  const name = newName(), file = (what: string, text: string) => ({ name: `${name} ${what}.md`, mimeType: 'text/markdown', buffer: Buffer.from(text) })
  const stuck = file('Fest', `Fest ${name}`), empty = file('Leer', ''), fine = file('Gut', `Gut ${name}`)
  // the same file is there only once, so the empty one may be known from another run
  const arrived = async ({ name }: { name: string }) => ((await (await request.get(api('/media'))).json()) as { entries: Media[] }).entries.find((m) => m.name === name || (name === empty.name && m.name.endsWith(' Leer.md')))?.ready
  await openApp(page, (await newPerson('Otto')).id, { view: 'documents' })
  const badge = page.getByTitle(/Einstellungen$/)
  await expect(badge.getByLabel('Synchron', { exact: true })).toBeVisible()
  await page.route((url) => /\/media\/[^/]+\/file$/.test(url.pathname), (route) => (route.request().postData()?.startsWith('Fest') ? route.fulfill({ status: 503 }) : route.continue()))
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Datei', exact: true }).click()
  await (await chooser).setFiles([stuck, empty, fine])

  await expect.poll(() => Promise.all([empty, fine].map(arrived))).toEqual([true, true])
  await expect(badge.getByLabel('1 Datei hängt')).toBeVisible({ timeout: 15_000 })
  await badge.click()
  await page.getByRole('menuitem', { name: '1 Datei hängt' }).click()
  const overview = page.getByRole('dialog', { name: 'Synchronisierung' })
  await expect(overview.getByText(stuck.name)).toBeVisible()
  await expect(overview.getByText(fine.name)).toHaveCount(0)
  await expect(overview.getByText('Fehler auf dem Server (503)')).toBeVisible()
  await expect(overview.getByText('Verbunden')).toBeVisible()

  await page.unrouteAll()
  await overview.getByRole('button', { name: 'Nochmal versuchen' }).click()
  await expect(overview.getByText('Alles übertragen')).toBeVisible()
  expect(await arrived(stuck)).toBe(true)
  await expect(badge.getByLabel('Synchron', { exact: true })).toBeAttached()
})
