import type { Page } from '@playwright/test'
import type { Sheet } from '@/model/media'
import { expect, newName, newPerson, newPhoto, openApp, test } from './app'
import { picture } from './photos'

/** A picture of a map, 3 : 2, about 4 km wide, somewhere at sea where no other test puts anything. */
async function newSheet() {
  const [x, y] = [-60 + Math.random() * 15, 30 + Math.random() * 15], title = newName(), wide = 0.045, high = (wide * Math.cos((y * Math.PI) / 180) * 2) / 3
  const sheet: Sheet = { points: [{ x: 0, y: 0, at: [x - wide / 2, y + high / 2] }, { x: 100, y: 0, at: [x + wide / 2, y + high / 2] }, { x: 0, y: 100, at: [x - wide / 2, y - high / 2] }] }
  const id = await newPhoto(title, [x, y], picture(title, 600, 400).buffer, { w: 600, h: 400 }, { sheet, sheetBy: 1 })
  return { id, title, x, y, wide, high }
}
const openPhoto = async (page: Page, id: string) => openApp(page, (await newPerson('Otto')).id, { view: 'photos', ui: { openPhoto: id } })
const panel = async (page: Page, isMobile: boolean) => {
  const info = page.getByRole('button', { name: 'Angaben' })
  // it may be open from the start on a computer
  if ((await info.getAttribute('aria-pressed')) !== 'true') await info.click()
  // phone: pulled up all the way
  if (isMobile) await page.getByRole('button', { name: 'Löschen' }).last().scrollIntoViewIfNeeded()
}

test('Auf dem Bild einer Karte steht der eigene Standort', async ({ page, context }) => {
  const { id, x, y, wide, high } = await newSheet()
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: x + wide / 4, latitude: y + high / 4, accuracy: 20 })
  await openPhoto(page, id)
  // allowed already: without asking for it
  const dot = page.locator('[data-over] .my-location-dot'), frame = page.locator('[data-frame][data-now]')
  await expect(dot).toBeVisible()
  const spot = async () => {
    const d = (await dot.boundingBox())!, f = (await frame.boundingBox())!
    return [(d.x + d.width / 2 - f.x) / f.width, (d.y + d.height / 2 - f.y) / f.height].map((v) => Math.round(v * 50) / 50)
  }
  await expect.poll(spot).toEqual([0.74, 0.24].map((v) => expect.closeTo(v, 1)))
  // a tap brings it to the middle, closer
  const before = (await frame.boundingBox())!.width
  await page.getByRole('button', { name: 'Mein Standort' }).click()
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(before * 2)
  // next to the map
  await context.setGeolocation({ longitude: x, latitude: y + high / 2 + 0.018, accuracy: 20 })
  await expect(page.getByText('2 km entfernt')).toBeVisible()
  await expect(dot).toHaveCount(0)
})

test('Der Standort steht auch ohne Netz auf dem Bild', async ({ page, context }) => {
  const { id, x, y } = await newSheet()
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: x, latitude: y, accuracy: 20 })
  // never opened with a net: only known to this device
  await openApp(page, (await newPerson('Otto')).id, { view: 'contacts' })
  await expect.poll(() => page.evaluate(async (id) => (await (await caches.open('media-sheets-v1')).keys()).filter((k) => k.url.includes(id)).length, id), { timeout: 20_000 }).toBe(2)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.evaluate((id) => {
    const ui = JSON.parse(localStorage.getItem('ui')!)
    localStorage.setItem('ui', JSON.stringify({ ...ui, state: { ...ui.state, mainView: 'photos', openPhoto: id } }))
  }, id)
  await page.reload()
  await expect(page.locator('[data-over] .my-location-dot')).toBeVisible()
  await expect.poll(() => page.locator('[data-frame][data-now] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300)
})

test('Das Bild liegt auf der großen Karte und lässt sich dort öffnen und wieder wegnehmen', async ({ page, isMobile }) => {
  const { id, x, y } = await newSheet()
  await openApp(page, (await newPerson('Otto')).id, { view: 'map', ui: { mapCamera: { center: [x, y], zoom: 12, bearing: 0, pitch: 0 } } })
  await expect(page.locator(`[data-media="${id}"]`)).toBeVisible()
  const middle = (await page.locator('.map-photo').first().boundingBox())!
  // beside the pin of the photo, but on the map in the picture (it is some 250 px wide)
  await page.mouse.click(middle.x + middle.width / 2 - 85, middle.y + middle.height / 2)
  await expect(page.getByRole('group', { name: 'Foto' })).toBeVisible()
  await panel(page, isMobile)
  await page.getByRole('button', { name: 'Von der Karte nehmen' }).click()
  await expect(page.getByRole('button', { name: 'Auf die Karte legen' })).toBeVisible()
  await expect(page.locator('[data-photo-viewer]').getByRole('button', { name: 'Mein Standort' })).toHaveCount(0)
})

test('Ein Bild lässt sich von Hand auf die Karte legen', async ({ page, isMobile }) => {
  const title = newName()
  const id = await newPhoto(title, [-50 + Math.random() * 5, 20 + Math.random() * 5], picture(title, 600, 400).buffer, { w: 600, h: 400 })
  await openPhoto(page, id)
  await panel(page, isMobile)
  await page.getByRole('button', { name: 'Auf die Karte legen' }).click()
  // nothing is written on it: by hand, at once or once that is known
  const byHand = page.getByRole('button', { name: 'Von Hand' }), dialog = page.getByRole('dialog', { name: 'Karte ausrichten' })
  await byHand.click({ timeout: 2000 }).catch(() => {})
  await expect(dialog).toBeVisible()
  const pane = (name: string) => dialog.getByRole('group', { name, exact: true })
  const tap = async (name: string, u: number, v: number) => {
    const b = (await pane(name).boundingBox())!
    await page.mouse.click(b.x + b.width * u, b.y + b.height * v)
  }
  await expect(pane('Bild').getByLabel('Ecke der Karte')).toHaveCount(4)
  await expect(pane('Karte').locator('.maplibregl-canvas')).toBeVisible()
  await tap('Bild', 0.4, 0.45)
  await expect(pane('Karte').getByText('Punkt 1 hier antippen')).toBeVisible()
  await tap('Karte', 0.3, 0.4)
  await tap('Bild', 0.6, 0.55)
  await expect(page.getByTitle('Fertig')).toBeDisabled()
  await tap('Karte', 0.7, 0.6)
  // the third one is guessed on the other side
  await tap('Bild', 0.45, 0.6)
  await expect(pane('Karte').getByLabel('Punkt 3')).toBeVisible()
  await page.getByRole('button', { name: 'Punkt 3 entfernen' }).click()
  await expect(dialog.getByLabel('Punkt 3', { exact: true })).toHaveCount(0)
  await page.getByTitle('Fertig').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ausrichten' })).toBeVisible()
})
