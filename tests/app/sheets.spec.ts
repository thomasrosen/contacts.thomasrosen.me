import type { Page } from '@playwright/test'
import { createEvent } from '@/model/events'
import type { Sheet } from '@/model/media'
import { addProp, getThing, setVal } from '@/model/ops'
import { askHere, expect, newName, newPerson, newPhoto, openApp, previewHere, reopenApp, test } from './app'
import { pdf, picture } from './photos'
import { api, device } from './server'

/** A picture of a map, 3 : 2, about 4 km wide, somewhere at sea where no other test puts anything. */
async function newSheet() {
  const [x, y] = [-60 + Math.random() * 15, 30 + Math.random() * 15], title = newName(), wide = 0.045, high = (wide * Math.cos((y * Math.PI) / 180) * 2) / 3
  const sheet: Sheet = { points: [{ x: 0, y: 0, at: [x - wide / 2, y + high / 2] }, { x: 100, y: 0, at: [x + wide / 2, y + high / 2] }, { x: 0, y: 100, at: [x - wide / 2, y - high / 2] }] }
  const id = await newPhoto(title, [x, y], picture(title, 600, 400).buffer, { w: 600, h: 400 }, { sheet, sheetBy: 1 })
  return { id, title, x, y, wide, high }
}
const openPhoto = async (page: Page, id: string) => openApp(page, (await newPerson('Otto')).id, { view: 'photos', ui: { openPhoto: id } })
const panel = async (page: Page) => {
  const info = page.getByRole('button', { name: 'Angaben' })
  // it may be open from the start on a computer
  if ((await info.getAttribute('aria-pressed')) !== 'true') await info.click()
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

test('Der Standort steht auch ohne Netz auf dem Bild', async ({ page, context, request }) => {
  const { id, x, y } = await newSheet()
  // the device that adds a file makes this one
  const small = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 400 })
    canvas.getContext('2d')!.fillRect(0, 0, 300, 200)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const made = await request.put(api(`/media/${id}/preview/1600`), { data: Buffer.from(small, 'base64'), headers: { 'content-type': 'image/jpeg' } })
  expect(made.status(), await made.text()).toBe(200)
  // a newer one without a preview does not keep it from coming
  await newSheet()
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: x, latitude: y, accuracy: 20 })
  // never opened with a net: only known to this device, which is not new (newHere.ts)
  await page.addInitScript(() => localStorage.setItem('hereSince', '0'))
  await openApp(page, (await newPerson('Otto')).id, { view: 'contacts' })
  await expect.poll(async () => [await previewHere(page, id, 1600), (await askHere(page, `/device/file/${id}/original`)).status], { timeout: 20_000 }).toEqual([true, 200])
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await reopenApp(page, { mainView: 'photos', openPhoto: id })
  await expect(page.locator('[data-over] .my-location-dot')).toBeVisible()
  await expect.poll(() => page.locator('[data-frame][data-now] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(300)
})

test('Auf der großen Karte liegt es gefaltet: ausklappen, einklappen, als Foto öffnen, ausblenden', async ({ page, isMobile }) => {
  // the longest way of all, over a map drawn without a graphics card: up to 29 s on GitHub already
  test.setTimeout(60_000)
  const { id, title, x, y } = await newSheet(), otto = await newPerson('Otto'), d = await device()
  // an address nobody knows the spot of: its button stands where the menu opens on a phone, which has to lie over it
  addProp(d.doc, 'test', getThing(d.doc, otto.id)!, 'adr', { label: 'Privat', extra: { street: 'Erfundene Straße', houseNumber: '1', locality: 'Nirgendwo', country: 'DE' } })
  await d.close()
  await openApp(page, otto.id, { view: 'map', ui: { mapCamera: { center: [x, y], zoom: 11, bearing: 0, pitch: 0 } } })
  const fold = page.locator(`.map-sheet[data-sheet="${id}"] .map-fold`), menu = page.getByRole('menu', { name: title }), pick = (name: string) => menu.getByRole('menuitem', { name }).click()
  const middle = { x: page.viewportSize()!.width / 2, y: page.viewportSize()!.height / 2 }
  const small = (await fold.boundingBox())!.width
  await expect(page.getByTitle('Adressen auf die Karte setzen')).toBeVisible()
  await fold.click()
  await expect.poll(async () => (await fold.boundingBox())!.width).toBeGreaterThan(small * 1.3)
  await expect(menu.getByRole('menuitem')).toHaveText(['Foto anzeigen', 'Über allem ausklappen', 'Unter Beschriftungen ausklappen'])
  await pick('Über allem ausklappen')
  await expect(fold).toHaveCount(0)
  await expect(page.locator('.map-unfold')).toHaveCount(0)
  // it stays like that, and a tap on it asks what to do
  await page.reload()
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await expect(async () => {
    await page.mouse.click(middle.x, middle.y)
    await expect(menu).toBeVisible({ timeout: 500 })
  }).toPass()
  await pick('Einklappen')
  await expect(page.locator('.map-unfold')).toHaveCount(0)
  await fold.click()
  await pick('Foto anzeigen')
  await expect(page.getByRole('group', { name: 'Foto', exact: true })).toBeVisible()
  await panel(page)
  const on = page.getByRole('switch', { name: 'Auf der großen Karte' })
  await on.click()
  await expect(on).not.toBeChecked()
  // phone: only the whole photo has the button back
  if (isMobile) await page.getByRole('button', { name: 'Angaben' }).click()
  await page.getByRole('button', { name: /^Zurück/ }).click()
  await expect(fold).toHaveCount(0)
  await expect(page.locator(`.map-photo [data-media="${id}"]`)).toBeVisible()
})

test('Schritt für Schritt auf die Karte legen: Umriss, dann Marker', async ({ page, context }) => {
  const at = { x: -50 + Math.random() * 5, y: 20 + Math.random() * 5 }, title = newName()
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ longitude: at.x + 0.01, latitude: at.y, accuracy: 10 })
  const id = await newPhoto(title, [at.x, at.y], picture(title, 600, 400).buffer, { w: 600, h: 400 })
  await openPhoto(page, id)
  await panel(page)
  await page.getByRole('button', { name: 'Auf die Karte legen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Karte ausrichten' }), button = (name: string) => dialog.getByRole('button', { name, exact: true })
  const pane = (name: string) => dialog.getByRole('group', { name, exact: true })
  const tap = async (name: string, u: number, v: number) => {
    const b = (await pane(name).boundingBox())!
    await page.mouse.click(b.x + b.width * u, b.y + b.height * v)
  }

  // the outline: one more point, and away with it
  const corners = pane('Bild').getByLabel('Punkt am Umriss')
  await expect(corners).toHaveCount(4)
  await expect(pane('Karte')).toBeHidden()
  await pane('Bild').getByLabel('Punkt hinzufügen').first().click()
  await expect(corners).toHaveCount(5)
  await corners.first().click()
  await button('Punkt entfernen').click()
  await expect(corners).toHaveCount(4)
  await button('Weiter').click()

  // the first marker at one's own place
  await expect(button('Weiter')).toBeDisabled()
  await expect(button('Am Aufnahmeort')).toBeVisible()
  await button('An meinem Standort').click()
  await expect(pane('Karte').getByLabel('Marker 1', { exact: true })).toBeVisible()
  await tap('Bild', 0.4, 0.45)
  await button('Weiter').click()
  // the second one is guessed on the map and has to be put right
  await tap('Bild', 0.6, 0.55)
  await expect(pane('Karte').getByLabel('Marker 2', { exact: true })).toBeVisible()
  await expect(button('Fertig')).toBeDisabled()
  await tap('Karte', 0.8, 0.8)
  await expect(button('Fertig')).toBeEnabled()
  // one more, looked at the first again, and the third away
  await button('Marker').click()
  await tap('Bild', 0.45, 0.6)
  await expect(pane('Karte').getByLabel('Marker 3', { exact: true })).toBeVisible()
  await button('Schritt Marker 1').click()
  await expect(button('Weiter')).toBeEnabled()
  await button('Weiter').click()
  await button('Fertig').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Auf der Karte zeigen' }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Von der Karte nehmen' }).click()
  await expect(page.getByRole('button', { name: 'Auf die Karte legen' })).toBeVisible()
  await expect(page.locator('[data-photo-viewer]').getByRole('button', { name: 'Mein Standort' })).toHaveCount(0)
})

test('Im Reisebericht liegt die Karte groß und gefaltet da, mit den Fotos des Tages darauf', async ({ page }) => {
  const sheet = await newSheet(), { x, y, wide, high } = sheet, day = `19${Math.floor(10 + Math.random() * 60)}-05-04`
  const taken = (time: string) => ({ dates: [{ id: 'taken', label: 'Aufgenommen', value: `${day}T${time}` }] })
  const first = await newPhoto(newName(), [x - wide / 4, y], picture('eins', 600, 400).buffer, { w: 600, h: 400 }, taken('10:00'))
  await newPhoto(newName(), [x + wide / 4, y + high / 4], picture('zwei', 600, 400).buffer, { w: 600, h: 400 }, taken('12:00'))
  const d = await device(), id = createEvent(d.doc, 'test', undefined, { start: day, end: '' }), event = getThing(d.doc, id)!
  setVal(d.doc, 'test', event, 'title', newName())
  await d.close()
  await openApp(page, (await newPerson('Otto')).id, { view: 'events' })
  const map = page.locator(`.journey-sheet[data-sheet="${sheet.id}"]`)
  // the page closes again as long as the event is not on this device yet
  await expect(async () => {
    await reopenApp(page, { page: { kind: 'event', id }, history: [] })
    await expect(map).toBeVisible({ timeout: 4000 })
  }).toPass()
  await map.scrollIntoViewIfNeeded()
  await expect(map.getByRole('button', { name: 'Karte öffnen' })).toBeVisible()
  await expect(map.locator('.map-photo-lift')).toHaveCount(2)
  await map.locator(`[data-media="${first}"]`).click()
  await expect(page.locator('[data-photo-viewer]')).toBeVisible()
})

/** Two pages, the second is a map: red on the left, blue on the right. */
const plan = () => pdf([{ w: 300, h: 400, boxes: [] }, { w: 600, h: 400, boxes: [{ colour: '1 0 0', at: [0, 0, 300, 400] }, { colour: '0 0 1', at: [300, 0, 300, 400] }] }])
const colourAt = async (page: Page, x: number, y: number) => {
  const shot = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64')
  return page.evaluate(async (shot) => {
    const c = new OffscreenCanvas(1, 1).getContext('2d')!
    c.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), 0, 0)
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => Math.round(v / 255))
  }, shot)
}

test('Eine PDF als Karte bleibt, wie sie gezeichnet ist: nur der eigene Standort geht andere Wege', async ({ page, context }) => {
  // the north is on the left, and drawn more than twice as big as the south
  const x = -60 + Math.random() * 15, y = 5 + Math.random() * 10, d = 0.01
  const sheet: Sheet = { page: 2, ratio: 1.5, points: [[10, 4], [70, 0], [95, -4]].flatMap(([left, north]) => [[10, 4], [90, 0]].map(([top, east]) => ({ x: left, y: top, at: [x + east * d, y + north * d] as [number, number] }))) }
  const id = await newPhoto(newName(), [0, 0], plan(), { w: 300, h: 400 }, { sheet, geo: undefined }, 'application/pdf')
  await context.grantPermissions(['geolocation'])
  const dot = page.getByRole('img', { name: 'Mein Standort' }).locator('.my-location-dot')
  const go = async (north: number) => {
    const before = await dot.boundingBox().catch(() => null)
    await context.setGeolocation({ longitude: x + 4 * d, latitude: y + north * d, accuracy: 20 })
    await expect.poll(async () => (await dot.boundingBox())?.x).not.toBe(before?.x)
    const b = (await dot.boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  await context.setGeolocation({ longitude: x + 2 * d, latitude: y + d, accuracy: 20 })
  await openPhoto(page, id)
  await expect(dot).toBeVisible()
  const middle = await go(0), north = await go(4), south = await go(-4), wide = (middle.x - north.x) / 0.6
  expect((south.x - middle.x) / wide).toBeCloseTo(0.25, 1)
  expect(Math.abs(north.y - middle.y) + Math.abs(south.y - middle.y)).toBeLessThan(4)
  // the colours change in the middle of the page, straight from top to bottom
  for (const down of [0.05, 0.4]) {
    await expect.poll(() => colourAt(page, middle.x - 0.15 * wide, middle.y + down * wide)).toEqual([0, 0, 1])
    await expect.poll(() => colourAt(page, middle.x - 0.25 * wide, middle.y + down * wide)).toEqual([1, 0, 0])
  }
  // and it can be read like every document
  await page.getByRole('button', { name: 'Als Dokument ansehen' }).click()
  await expect(page.locator('[data-page]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Als Karte ansehen' }).click()
  await expect(dot).toBeVisible()
})

test('Eine Seite einer PDF auf die Karte legen', async ({ page }) => {
  const title = newName(), x = -50 + Math.random() * 5, y = 5 + Math.random() * 5
  const id = await newPhoto(title, [x, y], plan(), { w: 300, h: 400 }, {}, 'application/pdf')
  await openPhoto(page, id)
  await panel(page)
  await page.getByRole('button', { name: 'Auf die Karte legen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Karte ausrichten' }), button = (name: string) => dialog.getByRole('button', { name, exact: true })
  const tap = async (name: string, u: number, v: number) => {
    const b = (await dialog.getByRole('group', { name, exact: true }).boundingBox())!
    await page.mouse.click(b.x + b.width * u, b.y + b.height * v)
  }
  await expect(dialog.getByText('Seite 1 von 2')).toBeVisible()
  await button('Nächste Seite').click()
  await expect(dialog.getByText('Seite 2 von 2')).toBeVisible()
  await expect(button('Nächste Seite')).toBeDisabled()
  await button('Weiter').click()
  for (const [n, u] of [[1, 0.35], [2, 0.65]]) {
    await expect(dialog.getByText(`Marker ${n}`, { exact: true })).toBeVisible()
    await expect(async () => {
      await tap('Bild', u, 0.5)
      await tap('Karte', u, 0.4)
      await expect(button(n === 1 ? 'Weiter' : 'Fertig')).toBeEnabled({ timeout: 500 })
    }).toPass()
    if (n === 1) await button('Weiter').click()
  }
  await button('Fertig').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Als Dokument ansehen' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Auf der großen Karte' })).toBeChecked()
})
