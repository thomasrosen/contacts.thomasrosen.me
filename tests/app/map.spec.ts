import { KIND } from '@/model/schema'
import { addAddress, addressAtSpot, createPlace, formatGeo } from '@/model/places'
import { createThing } from '@/model/ops'
import { expect, newName, newPhoto, openApp, reopenApp, test } from './app'
import { device } from './server'

type Spot = [number, number]
/** Somewhere at sea, where no other test puts anything. */
const somewhere = (): Spot => [-40 + Math.random() * 20, 30 + Math.random() * 20]
const metres = ([x, y]: Spot, east: number, north: number): Spot => [x + east / (111_320 * Math.cos((y * Math.PI) / 180)), y + north / 111_320]

async function people(at: { name: string; spot: Spot }[]) {
  const d = await device(), family = newName()
  const ids = at.map(({ name, spot }) => {
    const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: name }, { key: 'familyName', value: family }])
    addAddress(d.doc, 'test', id, addressAtSpot(d.doc, 'test', { geo: spot }))
    return id
  })
  await d.close()
  return { ids, family }
}
const zoomOf = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mapCamera.zoom as number)

test('Ein Stapel, der eng beieinander liegt, wird aufgelistet statt näher herangeholt', async ({ page }) => {
  const at = somewhere()
  const { ids, family } = await people([{ name: 'Anna', spot: at }, { name: 'Ben', spot: metres(at, 40, 0) }])
  const title = newName()
  await newPhoto(title, metres(at, 0, 40))
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 14, bearing: 0, pitch: 0 } } })
  const stack = page.locator('.map-pin', { has: page.locator('.map-count', { hasText: /^3$/ }) })
  await stack.click()
  await expect(page.getByText('Personen · 2')).toBeVisible()
  await expect(page.getByText(`Ben ${family}`)).toBeVisible()
  await expect(page.getByTitle(title, { exact: true })).toBeVisible()
  expect(await zoomOf(page)).toBe(14)
  // from here on to one of them, and back
  await page.getByText(`Ben ${family}`).click()
  await page.getByRole('button', { name: /^Zurück zu Umkreis/ }).click()
  await page.getByRole('button', { name: 'Danach filtern' }).click()
  await expect(page.getByRole('button', { name: /^Umkreis .* entfernen$/ })).toHaveCount(1)
})

test('Ein weiter Stapel wird näher herangeholt; mit Rechtsklick zeigt er alles', async ({ page, isMobile }) => {
  test.skip(isMobile, 'kein Rechtsklick')
  const at = somewhere(), title = newName()
  await newPhoto(`${title} 1`, at)
  await newPhoto(`${title} 2`, metres(at, 600, 0))
  const { ids } = await people([{ name: 'Clara', spot: metres(at, 0, 30_000) }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 11, bearing: 0, pitch: 0 } } })
  const stack = page.locator('.map-photo', { has: page.locator('.map-count') })
  await stack.locator('button').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Alle anzeigen' }).click()
  await expect(page.getByText('Fotos · 2')).toBeVisible()
  await stack.locator('button').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'In Fotos zeigen' }).click()
  await expect(page.getByRole('button', { name: /^Umkreis .* entfernen$/ })).toHaveCount(1)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mainView)).toBe('photos')

  const filter = await page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.filter)
  await reopenApp(page, { mainView: 'map', history: [], filter: { ...filter, tokens: [] } })
  await stack.locator('button').click()
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(12)
})

test('Personen werden unter der Maus ein wenig größer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keine Maus')
  const at = somewhere()
  const { ids } = await people([{ name: 'Anna', spot: at }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 14, bearing: 0, pitch: 0 } } })
  const pin = page.locator('.map-pin .map-grow')
  const width = async () => Math.round((await pin.boundingBox())!.width * 10) / 10
  const before = await width()
  await pin.hover()
  await expect.poll(width).toBeCloseTo(before * 1.1, 0)
  await page.mouse.move(5, 400)
  await expect.poll(width).toBe(before)
})

test('Orte wachsen auch, obwohl die Karte sie selbst zeichnet, und haben ihr Symbol danach wieder', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keine Maus')
  const at = somewhere(), d = await device()
  createPlace(d.doc, 'test', { name: 'Uferwiese', geo: at })
  await d.close()
  const { ids } = await people([{ name: 'Anna', spot: metres(at, 0, 30_000) }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 14, bearing: 0, pitch: 0 } } })
  const { x, y } = await page.locator('.maplibregl-canvas').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  const lifted = page.locator('.map-lifted .map-grow')
  // the map draws when it is ready
  await expect(async () => {
    await page.mouse.move(x + 60, y + 60)
    await page.mouse.move(x, y)
    await expect(lifted).toHaveClass(/is-on/, { timeout: 300 })
  }).toPass()
  await expect.poll(() => lifted.evaluate((el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth)).toBeCloseTo(1.1, 1)
  await page.mouse.move(x + 100, y + 100)
  await expect(lifted).toHaveCount(0)
})

test('Ein Ort öffnet sich mit einem Tipp, aus dem Menü und aus dem der Auswahl, solange nur er gewählt ist', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'kein Finger')
  const at = somewhere(), d = await device()
  const place = createPlace(d.doc, 'test', { name: 'Uferwiese', geo: at })
  await d.close()
  const { ids } = await people([{ name: 'Anna', spot: metres(at, 0, 30_000) }])
  const ui = { history: [], mapCamera: { center: at, zoom: 15, bearing: 0, pitch: 0 } }
  await openApp(page, ids[0], { view: 'map', ui })
  const middle = await page.locator('.maplibregl-canvas').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  const cdp = await page.context().newCDPSession(page)
  const press = async (ms: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [middle] })
    await page.waitForTimeout(ms)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const opened = () => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.history.at(-1)?.id)
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true })

  // an iPhone sends no click here: it has to work without one
  await page.evaluate(() => addEventListener('click', (e) => (e.target as Element).closest('.world-map') && e.stopImmediatePropagation(), true))
  await expect(async () => {
    await press(60)
    expect(await opened()).toBe(place)
  }).toPass()

  await reopenApp(page, ui)
  await expect(async () => {
    await press(700)
    await expect(item('Öffnen')).toBeVisible({ timeout: 500 })
  }).toPass()
  await item('Öffnen').click()
  await expect.poll(opened).toBe(place)

  await reopenApp(page, { ...ui, picked: [place] })
  await page.getByRole('button', { name: '1 ausgewählt' }).click()
  await item('Öffnen').click()
  await expect.poll(opened).toBe(place)

  await reopenApp(page, { ...ui, picked: [place, ids[0]] })
  await page.getByRole('button', { name: '2 ausgewählt' }).click()
  await expect(item('Bereiche')).toBeVisible()
  await expect(item('Öffnen')).toHaveCount(0)
})

test('Ein Klick macht aus einem Ort eine Nadel, und ihre Spitze bleibt auch gedreht und gekippt auf der Stelle', async ({ page, isMobile }) => {
  const at = somewhere(), d = await device()
  createPlace(d.doc, 'test', { name: 'Uferwiese', geo: at })
  await d.close()
  const { ids } = await people([{ name: 'Anna', spot: metres(at, 0, 30_000) }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 15, bearing: 40, pitch: 60 } } })
  const middle = await page.locator('.maplibregl-canvas').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  const dot = page.locator('.map-needle[title="Uferwiese"] .map-needle-dot')
  await expect(async () => {
    await page.mouse.click(middle.x, middle.y)
    await expect(dot).toHaveCount(1, { timeout: 500 })
  }).toPass()
  const off = async () => {
    const { x, y, width, height } = (await dot.boundingBox())!
    return [x + width / 2 - middle.x, y + height / 2 - middle.y]
  }
  if (!isMobile) return expect(Math.hypot(...(await off()) as Spot)).toBeLessThan(1.5)
  // the sheet comes half up and would be over it or close to it: the map moves the spot well above
  const sheet = page.locator('[data-slot=drawer-popup]')
  await expect.poll(async () => (await sheet.boundingBox())!.y - (middle.y + (await off())[1])).toBeGreaterThan(40)
  expect((await off())[1]).toBeLessThan(-10)
  expect(Math.abs((await off())[0])).toBeLessThan(1.5)
})

test('Wo jemand früher war, ist nur ein Punkt; ein Klick öffnet die Adresse, und auf dem Zeichen eines Orts liegt keiner', async ({ page }) => {
  const at = somewhere(), d = await device(), family = newName(), past = { end: '2020' }
  const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Anna' }, { key: 'familyName', value: family }])
  const address = (spot: Spot, label: string, more = {}) => addAddress(d.doc, 'test', id, { ...addressAtSpot(d.doc, 'test', { geo: spot }), ...more }, label)
  address(metres(at, 0, 1500), 'Lived')
  address(at, 'Lived', { ...past, value: 'Altes Haus' })
  // visited, and a place with a name: only its sign
  createPlace(d.doc, 'test', { name: 'Uferwiese', geo: metres(at, 1000, 0) })
  address(metres(at, 1000, 0), 'Visited')
  await d.close()
  await openApp(page, id, { view: 'map', ui: { mapCamera: { center: at, zoom: 14, bearing: 0, pitch: 0 } } })
  await expect(page.locator(`.map-pin[data-people="${id}"]`)).toHaveCount(1)
  const middle = await page.locator('.maplibregl-canvas').evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  const needle = page.locator('button.map-needle') // the small map on its page has one, too
  await expect(async () => {
    await page.mouse.click(middle.x, middle.y)
    await expect(needle).toHaveCount(1, { timeout: 500 })
  }).toPass()
  await expect(needle).toHaveAttribute('title', 'Ort ohne Namen')
  await expect(page.getByText(`Anna ${family}`).first()).toBeVisible()
})

test('Die Liste besuchter Orte liegt neben der Karte, nur diese sind darauf, und zurück geht es zur Person', async ({ page }) => {
  const at = somewhere(), d = await device(), family = newName()
  const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: 'Mira' }, { key: 'familyName', value: family }])
  addAddress(d.doc, 'test', id, { ...addressAtSpot(d.doc, 'test', { geo: at }), locality: 'Zuhause' }, 'Lived')
  for (const [i, town] of ['Kiel', 'Ulm'].entries()) addAddress(d.doc, 'test', id, { ...addressAtSpot(d.doc, 'test', { geo: metres(at, 40_000 * (i + 1), 0) }), locality: town }, 'Visited')
  await d.close()
  await openApp(page, id, { ui: { page: { kind: 'things', ids: [id] } } })
  await page.getByRole('button', { name: /Visited.*Kiel, Ulm/ }).click()
  await expect(page.getByText('2 Orte')).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mainView)).toBe('map')
  await expect(page.locator('.map-pin')).toHaveCount(0) // not the person at home
  await page.getByRole('button', { name: `Zurück zu Mira ${family}` }).click()
  await expect(page.getByRole('button', { name: /Visited.*Kiel, Ulm/ })).toBeVisible()
  await expect(page.getByText('2 Orte')).toHaveCount(0)
})

test('Mit der Umschalttaste ein Rechteck ziehen wählt aus, was darin liegt, und die Karte bleibt stehen', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keine Maus')
  const at = somewhere()
  const { ids, family } = await people([{ name: 'Anna', spot: at }, { name: 'Ben', spot: metres(at, 6000, 0) }, { name: 'Clara', spot: metres(at, 0, 12_000) }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 11, bearing: 0, pitch: 0 } } })
  const pin = (id: string) => page.locator(`.map-pin[data-people="${id}"]`)
  await expect(pin(ids[2])).toBeVisible()
  const a = (await pin(ids[0]).boundingBox())!, b = (await pin(ids[1]).boundingBox())!
  const before = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('ui')!).state.mapCamera))
  await page.keyboard.down('Shift')
  await page.mouse.move(a.x - 30, a.y - 30)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width + 30, b.y + b.height + 30, { steps: 6 })
  await expect(page.locator('[data-slot=choosing]')).toBeVisible()
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(page.locator('[data-slot=choosing]')).toBeHidden()
  // the menu waits until it is asked for
  const menu = page.getByRole('menu')
  await expect(page.getByRole('button', { name: '2 ausgewählt' })).toBeVisible()
  await expect(menu).toHaveCount(0)
  await page.getByRole('button', { name: '2 ausgewählt' }).click()
  await expect(menu.getByRole('menuitem', { name: 'Zusammen öffnen' })).toBeVisible()
  await expect(menu.getByText(`Anna ${family}`)).toBeVisible()
  await expect(menu.getByText(`Ben ${family}`)).toBeVisible()
  await expect(menu.getByText(`Clara ${family}`)).toHaveCount(0)
  await expect(menu.getByRole('menuitem', { name: 'Bereiche', exact: true })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('ui')!).state.mapCamera))).toBe(before)
})

test('In einer Gruppe ist nur markiert, wer ausgewählt ist, und niemand, wenn man ihn dort nicht sieht', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keine Tasten')
  const at = somewhere()
  const { ids } = await people(['Anna', 'Ben', 'Clara', 'David'].map((name, i) => ({ name, spot: metres(at, 6000 * (i - 1.5), 0) })))
  const d = await device()
  for (const id of ids) addAddress(d.doc, 'test', id, addressAtSpot(d.doc, 'test', { geo: metres(at, 0, 6000) }))
  await d.close()
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 11, bearing: 0, pitch: 0 } } })
  const alone = (id: string) => page.locator(`.map-pin[data-people="${id}"]`), marked = '.map-avatar.is-selected'
  const group = page.locator('.map-pin', { has: page.locator('.map-count') })
  await expect(group.locator('.map-avatar')).toHaveCount(3)
  let seen = 0
  for (const id of ids) {
    await alone(id).click({ modifiers: ['Control'] })
    await expect(alone(id).locator(marked)).toHaveCount(1)
    const n = await group.locator(marked).count()
    expect(n).toBeLessThanOrEqual(1)
    seen += n
    await alone(id).click({ modifiers: ['Control'] })
    await expect(page.locator(marked)).toHaveCount(0)
  }
  expect(seen).toBe(3)
  // the group itself is chosen with everybody in it
  await group.click({ modifiers: ['Control'] })
  await expect(page.locator(marked)).toHaveCount(3 + 4)
  await expect(page.getByRole('button', { name: '4 ausgewählt' })).toBeVisible()
})

test('Trackpad: Scrollen zoomt, zwei Finger drehen die Karte, Ziehen schiebt sie, mit Alt kippt sie, und Alt mit Klick bleibt das Menü', async ({ page, isMobile }) => {
  test.skip(isMobile, 'kein Trackpad')
  const at = somewhere()
  const { ids } = await people([{ name: 'Anna', spot: at }])
  await openApp(page, ids[0], { view: 'map', ui: { mapCamera: { center: at, zoom: 11, bearing: 0, pitch: 0 } } })
  const pin = page.locator(`.map-pin[data-people="${ids[0]}"]`)
  await expect(pin).toBeVisible()
  type Cam = { center: Spot; zoom: number; bearing: number; pitch: number }
  const cam = () => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mapCamera as Cam)
  const where = async () => {
    const b = (await pin.boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const start = await where(), x = start.x + 120, y = start.y + 90
  await page.mouse.move(x, y)

  // what a trackpad sends: 3 for each px
  const wheel = (init: { deltaX: number; deltaY: number; altKey?: boolean; shiftKey?: boolean }) => page.evaluate(([x, y, init]) => document.elementFromPoint(x, y)!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init })), [x, y, init] as const)
  await wheel({ deltaX: 0, deltaY: -70 })
  await expect.poll(async () => (await cam()).zoom).toBeCloseTo(11.5, 1)
  await wheel({ deltaX: 0, deltaY: 70 })
  await expect.poll(async () => (await cam()).zoom).toBeCloseTo(11, 1)
  // what is below the pointer stays there
  await expect.poll(async () => Math.round((await where()).x - start.x)).toBe(0)
  await page.mouse.down()
  await page.mouse.move(x - 30, y + 20, { steps: 4 })
  await page.waitForTimeout(200) // held still, so that it does not glide on
  await page.mouse.up()
  await expect.poll(async () => Math.round((await where()).x - start.x)).toBe(-30)
  expect(Math.round((await where()).y - start.y)).toBe(20)
  expect((await cam()).zoom).toBeCloseTo(11, 1)

  // with Shift too, also where the Mac makes sideways of it, and with Alt they turn and tilt
  await wheel({ deltaX: 0, deltaY: -70, shiftKey: true })
  await expect.poll(async () => (await cam()).zoom).toBeCloseTo(11.5, 1)
  await wheel({ deltaX: 70, deltaY: 0, shiftKey: true })
  await expect.poll(async () => (await cam()).zoom).toBeCloseTo(11, 1)
  await wheel({ deltaX: -50, deltaY: 100, altKey: true })
  await expect.poll(async () => (await cam()).pitch).toBeCloseTo(30, 0)
  expect((await cam()).bearing).toBeCloseTo(20, 0)
  await wheel({ deltaX: 50, deltaY: -100, altKey: true })
  await expect.poll(async () => (await cam()).pitch).toBeCloseTo(0, 5)

  // Safari: a pinch that turns
  await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y)!
    const send = (type: string, scale: number, rotation: number) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, rotation, clientX: x, clientY: y }))
    send('gesturestart', 1, 0)
    for (const i of [1, 2, 3, 4]) send('gesturechange', 1 + i / 4, i * 10)
    send('gestureend', 2, 40)
  }, [x, y])
  await expect.poll(async () => (await cam()).zoom).toBeCloseTo(12, 1)
  // the first bit does not count
  expect((await cam()).bearing).toBeCloseTo(-30, 0)
  await page.getByRole('button', { name: 'Norden nach oben' }).click()
  await expect.poll(async () => (await cam()).bearing).toBeCloseTo(0, 5)
  await expect(page.getByRole('button', { name: 'Norden nach oben' })).toHaveCount(0)

  await page.mouse.move(x, y)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(x + 50, y - 60, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await cam()).pitch).toBeGreaterThan(20)
  await expect.poll(async () => (await cam()).bearing).toBeGreaterThan(20)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.mouse.click(x, y)
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.up('Alt')
})

test('Die kleine Karte eines Termins steht still, ein Tipp zeigt auf der großen nur seine Orte', async ({ page, isMobile }) => {
  const at = somewhere(), d = await device(), geo = (north: number) => formatGeo(metres(at, 0, north))
  const fest = createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: 'Sommerfest' }, { key: 'date', label: 'Beginn', value: '2027-02-03' }, { key: 'adr', value: 'Uferwiese', extra: { geo: geo(0) } }])
  createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: 'Konzert' }, { key: 'date', label: 'Beginn', value: '2027-02-03T18:00' }, { key: 'partOf', value: fest }, { key: 'adr', value: 'Bühne', extra: { geo: geo(600) } }])
  await d.close()
  const { ids } = await people([{ name: 'Anna', spot: metres(at, 0, 300) }])
  await openApp(page, ids[0], { view: 'map', open: { kind: 'event', id: fest } })
  const small = page.getByRole('button', { name: 'Auf der Karte zeigen' }).filter({ visible: true }).first()
  const b = (await small.boundingBox({ timeout: 20_000 }))!
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [b.x + b.width / 2, b.y + b.height / 2])).toBe('BUTTON')
  await small.click()
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state)
  await expect.poll(async () => (await state()).filter.tokens).toEqual([{ k: 'thing', id: fest, role: 'at' }])
  expect((await state()).mainView).toBe('map')
  // somebody lives between the two places, and is not there
  await expect.poll(async () => Math.abs(((await state()).mapCamera?.center[1] ?? Infinity) - metres(at, 0, 300)[1])).toBeLessThan(isMobile ? 0.01 : 0.004)
  await expect(page.locator('.world-map .maplibregl-marker').filter({ visible: true })).toHaveCount(0)
  await expect(page.getByText('Orte: Sommerfest').filter({ visible: true }).first()).toBeVisible()
})

test('Wird das Fenster größer oder kleiner, ist die Karte in keinem Bild leer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Dort gibt es keine Fenster')
  // a canvas is empty once its size changes: in each frame it has to be drawn after that
  await page.addInitScript(() => {
    const seen = { frames: 0, empty: 0 }, channel = new MessageChannel(), big = (c: unknown) => c instanceof HTMLCanvasElement && c.classList.contains('maplibregl-canvas')
    let empty = false, resized = false
    for (const side of ['width', 'height'] as const) {
      const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side)!
      Object.defineProperty(HTMLCanvasElement.prototype, side, { ...own, set(this: HTMLCanvasElement, n: number) { own.set!.call(this, n); if (big(this)) empty = resized = true } })
    }
    const draw = WebGL2RenderingContext.prototype.drawElements
    WebGL2RenderingContext.prototype.drawElements = function (...args) { draw.apply(this, args); if (big(this.canvas)) empty = false }
    // comes after the frame it was sent in was drawn
    channel.port1.onmessage = () => { if (resized) { seen.frames++; if (empty) seen.empty++ } resized = false }
    const next = () => { channel.port2.postMessage(0); requestAnimationFrame(next) }
    next()
    Object.assign(window, { seen })
  })
  const { ids } = await people([{ name: 'Anna', spot: somewhere() }])
  await openApp(page, ids[0], { view: 'map' })
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await page.waitForFunction(() => !!(window as unknown as { contacts?: unknown }).contacts)
  await page.waitForTimeout(1500)
  const seen = () => page.evaluate(() => (window as unknown as { seen: { frames: number; empty: number } }).seen), before = await seen()
  for (let i = 1; i <= 20; i++) {
    await page.setViewportSize({ width: 1280 - i * 10, height: 800 - i * 5 })
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  }
  const after = await seen()
  expect(after.frames - before.frames).toBeGreaterThan(10)
  expect(after.empty - before.empty).toBe(0)
  const box = await page.locator('.maplibregl-canvas').boundingBox()
  expect([box?.width, box?.height]).toEqual([1080, 700])
})
