import { expect, newName, newPerson, openApp, test } from './app'
import { api } from './server'

/** Files that were added earlier and never arrived, as the app keeps them on the device. */
const leave = (files: { id: string; name: string; text: string }[]) =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('media', 1)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const tx = req.result.transaction(['entries', 'ops', 'files'], 'readwrite'), at = Date.now()
      files.forEach(({ id, name, text }, i) => {
        const body = { by: 'test', at, name, mime: 'text/markdown', size: text.length, hash: id, props: {}, links: [] }
        tx.objectStore('entries').put({ ...body, id, seq: 0, ready: false, preview: 'none', createdAt: at, createdBy: 'test', updatedAt: at, updatedBy: 'test' })
        tx.objectStore('ops').put({ n: at + i, id, kind: 'create', body })
        tx.objectStore('files').put(new File([text], name, { type: 'text/markdown' }), id)
      })
      tx.oncomplete = () => (req.result.close(), resolve())
      tx.onerror = () => reject(tx.error)
    }
  })

test('Eine Datei, die nicht durchkommt, hält die anderen nicht auf; die Übersicht sagt, warum, und ein neuer Versuch schickt sie', async ({ page, request }) => {
  const name = newName(), file = (what: string, text: string) => ({ id: crypto.randomUUID(), name: `${name} ${what}.md`, text })
  const stuck = file('Fest', 'Hallo'), empty = file('Leer', ''), fine = file('Gut', 'Hallo')
  const ready = async ({ id }: { id: string }) => (await request.get(api(`/media/${id}/original`))).status()
  await openApp(page, (await newPerson('Otto')).id)
  const badge = page.getByTitle(/Einstellungen$/)
  await expect(badge.getByLabel('Synchron', { exact: true })).toBeVisible()
  await page.evaluate(leave, [stuck, empty, fine])
  await page.route((url) => url.pathname.endsWith(`/media/${stuck.id}/file`), (route) => route.fulfill({ status: 503 }))
  await page.reload()

  await expect.poll(() => Promise.all([empty, fine].map(ready))).toEqual([200, 200])
  await expect(badge.getByLabel('1 Datei hängt')).toBeVisible()
  await badge.click()
  await page.getByRole('menuitem', { name: '1 Datei hängt' }).click()
  const overview = page.getByRole('dialog', { name: 'Synchronisierung' })
  await expect(overview.getByText(stuck.name)).toBeVisible()
  await expect(overview.getByText(fine.name)).toHaveCount(0)
  await expect(overview.getByText('Fehler auf dem Server (503)')).toBeVisible()

  await page.unrouteAll()
  await overview.getByRole('button', { name: 'Nochmal versuchen' }).click()
  await expect(overview.getByText('Alles übertragen')).toBeVisible()
  expect(await ready(stuck)).toBe(200)
  await expect(badge.getByLabel('Synchron', { exact: true })).toBeAttached()
})
