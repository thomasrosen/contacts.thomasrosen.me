import type { Page } from '@playwright/test'
import { expect, newFamily, openApp, test } from './app'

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
      await expect(page.getByRole('menuitem', { name: 'Bereiche', exact: true })).toBeVisible()
      await expect(page.getByText(/^\d+ ausgewählt$/)).toBeVisible()
      expect(await still()).toEqual(before)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)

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
