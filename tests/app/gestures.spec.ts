import type { Locator, Page } from '@playwright/test'
import type { Selection } from '@/context'
import { EMPTY_FILTER } from '@/model/filter'
import type { Step, UiState } from '@/state/ui'
import { expect, newFamily, newPhoto, openApp, ready, test } from './app'
import { picture } from './photos'
import { api } from './server'

type At = { x: number; y: number }

/** The family tree and the org chart move and zoom alike (src/hooks/usePanZoom.ts). */
for (const view of ['tree', 'orgs'] as const)
  test.describe(`Gesten in „${view}“`, () => {
    /** The drawing, once it stands still: `at` is a spot with some room to everything one can click (Chromium moves a finger to what is close). */
    async function open(page: Page) {
      const { id } = await newFamily()
      await openApp(page, id, { view })
      const area = page.locator('.touch-none.overflow-clip', { has: page.locator('[data-person]') })
      await expect(area.locator('[data-person]').first()).toBeVisible()
      const cam = () =>
        area.locator('.origin-top-left').evaluate((el) => {
          const m = new DOMMatrix(getComputedStyle(el).transform)
          return { x: m.e, y: m.f, k: m.a }
        })
      const still = async () => {
        let last = ''
        await expect.poll(async () => {
          const now = JSON.stringify(await cam()), same = now === last
          last = now
          return same
        }, { intervals: [250] }).toBe(true)
        return cam()
      }
      await still()
      const at = await area.evaluate((el) => {
        const r = el.getBoundingClientRect()
        for (let y = r.bottom - 160; y > r.top + 200; y -= 20)
          for (let x = r.left + 100; x < r.right - 120; x += 20) {
            const free = [[0, 0], [-60, 0], [60, 0], [0, -30], [0, 30]].every(([dx, dy]) => {
              const hit = document.elementFromPoint(x + dx, y + dy)
              return hit && el.contains(hit) && !hit.closest('[data-tree-ui],[data-person],[data-line],button,path')
            })
            if (free) return { x, y }
          }
        throw new Error('No free spot')
      })
      const box = (await area.boundingBox())!
      /** Which point of the drawing is at `at`. */
      const below = (c: { x: number; y: number; k: number }) => ({ x: (at.x - box.x - c.x) / c.k, y: (at.y - box.y - c.y) / c.k })
      const zoomed = async (before: { x: number; y: number; k: number }, factor: number) => {
        const now = await still()
        expect(now.k / before.k).toBeCloseTo(factor, 1)
        expect(Math.abs(below(now).x - below(before).x)).toBeLessThan(3)
        expect(Math.abs(below(now).y - below(before).y)).toBeLessThan(3)
      }
      return { area, at, cam, still, zoomed }
    }
    async function fingers(page: Page) {
      const cdp = await page.context().newCDPSession(page)
      type Type = 'touchStart' | 'touchMove' | 'touchEnd'
      const send = (timestamp: number | undefined, type: Type, points: At[]) => cdp.send('Input.dispatchTouchEvent', { type, timestamp, touchPoints: points.map((p, id) => ({ ...p, id })) })
      return Object.assign((type: Type, ...points: At[]) => send(undefined, type, points), { at: (seconds: number, type: Type, ...points: At[]) => send(seconds, type, points) })
    }

    test('Trackpad: Pinch in Safari und in Chrome, Schieben, Doppelklick', async ({ page, isMobile }) => {
      test.skip(isMobile)
      const { area, at, cam, still, zoomed } = await open(page)
      let before = await cam()
      // Safari's events, which Chromium does not have
      await area.evaluate((el, at) => {
        const send = (type: string, scale: number) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: at.x, clientY: at.y }))
        send('gesturestart', 1)
        for (const s of [1.1, 1.3, 1.5]) send('gesturechange', s)
        send('gestureend', 1.5)
      }, at)
      await zoomed(before, 1.5)

      before = await cam()
      await page.mouse.move(at.x, at.y)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, 40)
      await page.keyboard.up('Control')
      await zoomed(before, Math.exp(-0.4))

      before = await cam()
      await page.mouse.wheel(30, 20)
      const moved = await still()
      expect(moved.x).toBeCloseTo(before.x - 30, 0)
      expect(moved.y).toBeCloseTo(before.y - 20, 0)

      await page.mouse.dblclick(at.x, at.y)
      await zoomed(moved, 2)
    })

    test('Maus: Ein Rechteck auf dem Hintergrund wählt aus, die mittlere Taste schiebt', async ({ page, isMobile }) => {
      test.skip(isMobile)
      const { area, at, still } = await open(page)
      const before = await still()
      const who = (await area.locator('[data-person]').first().boundingBox())!
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.move(who.x + who.width / 2 + (who.x > at.x ? 8 : -8), who.y + who.height / 2 + (who.y > at.y ? 8 : -8), { steps: 6 })
      await expect(page.locator('[data-slot=choosing]')).toBeVisible()
      await page.mouse.up()
      await expect(page.locator('[data-slot=choosing]')).toBeHidden()
      await expect(page.getByRole('button', { name: /\d+ ausgewählt$/ })).toBeVisible()
      await expect(page.getByRole('menu')).toHaveCount(0)
      expect(await still()).toEqual(before)

      await page.mouse.move(at.x, at.y)
      await page.mouse.down({ button: 'middle' })
      await page.mouse.move(at.x + 40, at.y + 25, { steps: 4 })
      await page.mouse.up({ button: 'middle' })
      const moved = await still()
      expect(moved.x).toBeCloseTo(before.x + 40, 0)
      expect(moved.y).toBeCloseTo(before.y + 25, 0)
    })

    test('Finger: Pinch, Doppeltipp, Tipp mit zwei Fingern, Nachgleiten', async ({ page, isMobile }) => {
      test.skip(!isMobile)
      const { at, cam, still, zoomed } = await open(page)
      const touch = await fingers(page)
      const pair = (d: number) => [{ x: at.x - d, y: at.y }, { x: at.x + d, y: at.y }]
      let before = await cam()
      await touch('touchStart', ...pair(30))
      for (const d of [35, 40, 45]) await touch('touchMove', ...pair(d))
      await touch('touchEnd')
      await zoomed(before, 1.5)

      before = await cam()
      // with times of its own, so that a busy machine makes no slow finger of it
      let start = Date.now() / 1000
      for (const tap of [start, start + 0.2]) {
        await touch.at(tap, 'touchStart', at)
        await touch.at(tap + 0.06, 'touchEnd')
      }
      await zoomed(before, 2)

      before = await cam()
      start = Date.now() / 1000
      await touch.at(start, 'touchStart', ...pair(30))
      await touch.at(start + 0.06, 'touchEnd')
      await zoomed(before, 0.5)

      before = await cam()
      start = Date.now() / 1000
      await touch.at(start, 'touchStart', at)
      for (let i = 1; i <= 6; i++) await touch.at(start + i * 0.012, 'touchMove', { x: at.x, y: at.y - i * 12 })
      await touch.at(start + 0.08, 'touchEnd')
      const after = await still()
      expect(before.y - after.y).toBeGreaterThan(90) // further than the 72 px of the finger
      expect(after.k).toBe(before.k)
    })
  })

/** What opens over a view on a phone (EditorSheet in src/App.tsx). */
test('Handy: Die Seite rastet ganz oben, knapp halb und beim Titel ein, und ganz nach unten ist sie zu', async ({ page, isMobile }) => {
  test.skip(!isMobile)
  const { id, name } = await newFamily()
  await openApp(page, id, { view: 'graph', open: { kind: 'things', ids: [id] } })
  const sheet = page.locator('[data-slot=drawer-popup]'), height = page.viewportSize()!.height
  await expect(sheet.getByText(name).first()).toBeVisible()
  const top = () => sheet.evaluate((el) => Math.round(el.getBoundingClientRect().top))
  /** how much of the screen it takes up, in percent, once it stands still */
  const stands = async (percent: number) => expect.poll(async () => Math.abs(100 * (1 - (await top()) / height) - percent)).toBeLessThan(1)
  const cdp = await page.context().newCDPSession(page)
  /** A finger goes from `y` by `dy` in `ms`; the times are said, as this machine may be slow. Slowly, it rests before it lets go. */
  const swipe = async (y: number, dy: number, ms: number) => {
    const start = Date.now() / 1000
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', after: number, at?: number) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: start + after / 1000, touchPoints: at === undefined ? [] : [{ x: 200, y: at }] })
    await send('touchStart', 0, y)
    for (let i = 1; i <= 10; i++) await send('touchMove', (ms * i) / 10, y + (dy * i) / 10)
    await send('touchEnd', ms > 300 ? ms + 300 : ms + 5)
  }
  const title = async () => (await top()) + 35
  const low = Math.round((100 * 128) / height)
  await stands(100)
  // a flick goes to the next rest below the finger, from the top not past the middle
  await swipe(await title(), 120, 80)
  await stands(44)
  // on what is in it: first the sheet comes up, then that scrolls
  await swipe(height * 0.75, -300, 120)
  await stands(100)
  await swipe(height * 0.75, -60, 400)
  await stands(100)
  await swipe(await title(), height * 0.5, 500)
  await stands(44)
  await swipe(await title(), 100, 80)
  await stands(low)
  // slowly pulled all the way up at once
  await swipe(await title(), -height * 0.75, 600)
  await stands(100)
  await swipe(await title(), height * 0.8, 600)
  await stands(low)
  await swipe(await title(), 60, 60)
  await expect(sheet).toHaveCount(0)
})

/** src/components/edgeSwipe.ts: what a step does follows the finger. */
test.describe('Handy: Wischen vom Rand', () => {
  test.skip(({ isMobile }) => !isMobile)
  const person = (id: string): Selection => ({ kind: 'things', ids: [id] })
  async function open(page: Page, who: string, name: string, ui: Partial<UiState>, past: Partial<Step>[]) {
    const filter = { ...EMPTY_FILTER, tokens: [{ k: 'text' as const, id: name }] }
    const step: Step = { view: 'contacts', page: null, panel: [], photoPage: 'all', photoScroll: 0, calendar: { mode: 'month', day: '', span: 'year' }, filter, narrowed: false }
    await openApp(page, who, { ui: { photoPage: 'all', filter, ...ui, past: past.map((p) => ({ ...step, ...p })) } })
    await ready(page)
    const cdp = await page.context().newCDPSession(page), w = page.viewportSize()!.width
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number, x?: number) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: at, touchPoints: x === undefined ? [] : [{ x, y: 420 }] })
    /** Slowly from one x to another, where it rests; what it gives lifts the finger. */
    const pull = async (from: number, to: number) => {
      const start = Date.now() / 1000
      await send('touchStart', start, from)
      for (let i = 1; i <= 10; i++) await send('touchMove', start + i * 0.03, from + ((to - from) * i) / 10)
      return () => send('touchEnd', start + 1)
    }
    const swipe = async (from: number, to: number) => (await pull(from, to))()
    /** Nothing of it is left. */
    const still = () => expect(page.locator('html[data-swipes], [data-copy], .swipe-shade')).toHaveCount(0)
    return { pull, still, back: () => swipe(4, w - 40).then(still), on: () => swipe(w - 4, 40).then(still), swipe, w }
  }
  const box = (l: Locator) => l.evaluate((el) => ((r) => ({ x: Math.round(r.x), y: Math.round(r.y) }))(el.getBoundingClientRect()))

  test('Eine Seite geht mit dem Finger, auf halbem Weg losgelassen bleibt sie, und vom rechten Rand kommt sie wieder', async ({ page }) => {
    const { id, name } = await newFamily()
    const { pull, still, back, on, swipe, w } = await open(page, id, name, { mainView: 'contacts', page: person(id) }, [{}])
    const body = page.locator('[data-stage] > [data-frame^="page|"]'), row = page.locator(`[data-stage] [data-pick="${id}"]`).first()
    await expect(body).toContainText(name)
    const up = await pull(4, 134)
    await expect.poll(async () => (await box(body)).x).toBeGreaterThan(90)
    await expect(row).toBeVisible()
    await up()
    await still()
    expect(await box(body)).toEqual({ x: 0, y: 0 })
    // from further in it means what is there
    await swipe(60, w - 20)
    await expect(body).toHaveCount(1)
    await back()
    await expect(body).toHaveCount(0)
    await expect(row).toBeVisible()
    await on()
    await expect(body).toContainText(name)
    expect(await box(body)).toEqual({ x: 0, y: 0 })
  })

  test('Das Sheet geht nach unten und kommt wieder, eine andere Ansicht schiebt sich herein', async ({ page }) => {
    const { id, name } = await newFamily()
    const { pull, still, back, on } = await open(page, id, name, { mainView: 'graph', history: [person(id)] }, [{ view: 'contacts' }, { view: 'graph' }])
    const sheet = page.locator('[data-page-sheet]'), list = page.locator(`[data-stage] [data-pick="${id}"]`).first()
    await expect(sheet).toContainText(name)
    await expect.poll(async () => (await box(sheet)).y).toBe(0)
    const up = await pull(4, 134)
    await expect.poll(async () => (await box(sheet)).y).toBeGreaterThan(120)
    await up()
    await still()
    expect((await box(sheet)).y).toBe(0)
    await back()
    await expect(sheet).toHaveCount(0)
    const half = await pull(4, 134)
    await expect(page.locator('body > [data-copy]')).toHaveCount(1)
    await expect(list).toBeVisible()
    await half()
    await still()
    await expect(page.locator('[data-frame="view|graph"]')).toBeVisible()
    await back()
    await expect(list).toBeVisible()
    await on()
    await expect(page.locator('[data-frame="view|graph"]')).toBeVisible()
    await on()
    await expect(sheet).toContainText(name)
  })
})

/** A photo lies over the sheet it was opened from (EditorSheets in src/App.tsx). */
test('Handy: Ein Foto von einer Seite geht über ihr auf und wieder zu, und sie bleibt dabei, wo sie ist', async ({ page, isMobile, request }) => {
  test.skip(!isMobile)
  const { id, name } = await newFamily(), { buffer } = picture('', 300, 400)
  const photo = await newPhoto(`Foto ${name}`, [13.4, 52.5], buffer, { w: 300, h: 400 })
  await request.patch(api(`/media/${photo}`), { data: { by: 'test', links: [{ id: 'l1', thing: id }] } })
  await openApp(page, id, { ui: { mainView: 'contacts', history: [{ kind: 'things', ids: [id] }] } })
  const sheet = page.locator('[data-page-sheet]'), tile = sheet.locator(`[data-media="${photo}"]`).first(), viewer = page.locator('[data-photo-viewer]')
  await expect(tile).toBeVisible()
  await expect.poll(() => sheet.evaluate((el) => el.getBoundingClientRect().top)).toBe(0)
  await page.waitForTimeout(500)
  /** Where it stands in every frame from now on, and how far its page was moved or is see-through. */
  await page.evaluate(() => {
    const seen = new Set<string>()
    Object.assign(window, { seen })
    const look = () => {
      const el = document.querySelector('[data-page-sheet]'), body = el?.querySelector('[data-media]')?.closest('.overflow-y-auto')
      seen.add(el && body ? [el.getBoundingClientRect().top, body.getBoundingClientRect().left, getComputedStyle(body).opacity].join() : 'gone')
      requestAnimationFrame(look)
    }
    look()
  })
  const seen = () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])
  const picked = () => viewer.evaluate((el) => el.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)))
  await tile.click()
  await expect(viewer.locator('[data-now] img')).toBeVisible()
  expect(await picked()).toBe(true)
  await page.waitForTimeout(600)
  await page.locator('[data-steps] button').first().click()
  await expect(viewer).toHaveCount(0)
  await page.waitForTimeout(600)
  await expect(tile).toBeVisible()
  expect(await seen()).toEqual(['0,0,1'])
  // it can be used again
  await tile.click()
  await expect(viewer).toBeVisible()
})
