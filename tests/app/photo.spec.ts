import type { Page } from '@playwright/test'
import type { Media } from '@/model/media'
import { expect, newPerson, openApp, test, libraryThere } from './app'
import { api } from './server'

/** A grey photo with a red spot at the top left, where this person is marked. */
async function newPhoto(page: Page, thing: string) {
  const path = `/media/${crypto.randomUUID()}`
  return page.evaluate(
    async ({ entry, file, thing }) => {
      const canvas = document.createElement('canvas')
      Object.assign(canvas, { width: 1200, height: 800 })
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#888'
      ctx.fillRect(0, 0, 1200, 800)
      ctx.fillStyle = '#f00'
      ctx.arc(300, 200, 72, 0, 7)
      ctx.fill()
      // no two of the same
      ctx.fillStyle = `#${Math.random().toString(16).slice(2, 8)}`
      ctx.fillRect(1100, 700, 20, 20)
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9))
      const links = [{ id: crypto.randomUUID(), thing, shape: { t: 'circle', x: 25, y: 25, r: 6 } }]
      const body = JSON.stringify({ by: thing, at: Date.now(), name: 'Test.jpg', mime: 'image/jpeg', size: blob!.size, hash: crypto.randomUUID(), w: 1200, h: 800, props: { faces: [], facesBy: 2 }, links })
      await fetch(entry, { method: 'POST', body })
      return ((await (await fetch(file, { method: 'PUT', body: blob })).json()) as { entry: Media }).entry
    },
    { entry: api(path), file: api(`${path}/file`), thing },
  )
}

/** The open photo: its shape, and the colour of what is shown in the middle of the mark. */
const look = (page: Page) =>
  page.evaluate(() => {
    const img = document.querySelector<HTMLImageElement>('[data-frame][data-now] img'), mark = document.querySelector('[data-mark]')
    if (!img?.naturalWidth || !mark) return null
    const a = img.getBoundingClientRect(), b = mark.getBoundingClientRect()
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: img.naturalWidth, height: img.naturalHeight })
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const at = (x: number, y: number) => {
      const [r, g] = ctx.getImageData(Math.round(((x - a.left) / a.width) * canvas.width), Math.round(((y - a.top) / a.height) * canvas.height), 1, 1).data
      return r > 200 && g < 60 ? 'red' : 'grey'
    }
    const x = b.left + b.width / 2, y = b.top + b.height / 2, r = b.width / 2
    return { shape: (img.naturalWidth / img.naturalHeight).toFixed(1), frame: (a.width / a.height).toFixed(1), inside: [at(x, y), at(x + r * 0.8, y), at(x, y - r * 0.8)].join(), outside: [at(x + r * 1.2, y), at(x, y + r * 1.2)].join() }
  })

test('Ein Foto lässt sich drehen: die Markierung bleibt auf der Person, die Datei bleibt, wie sie ist', async ({ page, isMobile }) => {
  const { id } = await newPerson('Anna')
  await openApp(page, id, { view: 'photos' })
  const m = await newPhoto(page, id)
  const stored = () => libraryThere().then((all) => all.find((x) => x.id === m.id)!)
  const file = () => page.evaluate(async (path) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await (await fetch(path)).arrayBuffer()))].join(), api(`/media/${m.id}/original`))
  const before = await file()
  await page.getByRole('button', { name: /^Alle \d/ }).filter({ visible: true }).first().click()
  await page.locator(`[data-media="${m.id}"]`).first().click()

  const good = { inside: 'red,red,red', outside: 'grey,grey' }
  await expect.poll(() => look(page)).toEqual({ shape: '1.5', frame: '1.5', ...good })
  // phone: at the bottom, else in the menu
  if (!isMobile) await page.getByRole('group', { name: 'Foto', exact: true }).getByRole('button', { name: 'Mehr' }).click()
  const turn = page.getByRole(isMobile ? 'button' : 'menuitem', { name: 'Nach links drehen' })
  await turn.click()
  await expect.poll(() => look(page)).toEqual({ shape: '0.7', frame: '0.7', ...good })
  await turn.click()
  await turn.click() // both count, also while it still turns
  await expect.poll(async () => (await stored()).props.edits?.turn).toBe(90)
  await expect.poll(() => look(page)).toEqual({ shape: '0.7', frame: '0.7', ...good })

  // everything kept about it is as it was
  const now = await stored()
  expect([now.w, now.h, now.links]).toEqual([1200, 800, m.links])
  expect(await file()).toBe(before)

  await page.reload()
  // it is still open
  await expect.poll(() => look(page)).toEqual({ shape: '0.7', frame: '0.7', ...good })
})

test('Ein Foto wird erst nach einer Rückfrage gelöscht', async ({ page }) => {
  const { id } = await newPerson('Anna')
  await openApp(page, id, { view: 'photos' })
  const m = await newPhoto(page, id)
  await page.getByRole('button', { name: /^Alle \d/ }).filter({ visible: true }).first().click()
  await page.locator(`[data-media="${m.id}"]`).first().click()
  const viewer = page.getByRole('group', { name: 'Foto', exact: true }), gone = () => libraryThere().then((all) => !!all.find((x) => x.id === m.id)!.deletedAt)
  const ask = async () => {
    await viewer.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('menuitem', { name: 'Löschen' }).click()
    return page.getByRole('dialog', { name: 'Foto löschen?' })
  }
  await (await ask()).getByRole('button', { name: 'Abbrechen' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await gone()).toBe(false)
  await (await ask()).getByRole('button', { name: 'Löschen' }).click()
  await expect.poll(gone).toBe(true)
})

test.describe('Teilen oder Laden', () => {
  /** What is in the menu of the open photo, on a device that can share files or not, in the browser or installed. Turning it, its areas and the help are not what this is about. */
  const menu = async (page: Page, { shares, app }: { shares: boolean; app: boolean }) => {
    await page.addInitScript(
      ({ shares, app }) => {
        Object.assign(navigator, { canShare: () => shares, share: async (d: ShareData) => void Object.assign(window, { shared: d.files!.map((f) => f.name) }) })
        const real = window.matchMedia.bind(window)
        window.matchMedia = (q) => (app && q.includes('standalone') ? Object.assign(real('all'), {}) : real(q))
      },
      { shares, app },
    )
    const { id } = await newPerson('Anna')
    await openApp(page, id, { view: 'photos' })
    const m = await newPhoto(page, id)
    await page.getByRole('button', { name: /^Alle \d/ }).filter({ visible: true }).first().click()
    await page.locator(`[data-media="${m.id}"]`).first().click()
    await page.getByRole('group', { name: 'Foto', exact: true }).getByRole('button', { name: 'Mehr' }).click()
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeVisible()
    return (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim()).filter((t) => !t.includes('drehen') && !t.includes('Bereich') && t !== 'Hilfe')
  }
  test('Handy, das teilen kann: nur Teilen', async ({ page, isMobile }) => {
    test.skip(!isMobile)
    expect(await menu(page, { shares: true, app: false })).toEqual(['Teilen', 'Als Profilbild verwenden', 'Löschen'])
    await page.getByRole('menuitem', { name: 'Teilen' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: string[] }).shared)).toEqual(['Test.jpg'])
    await expect(page.getByRole('menu')).toHaveCount(0)
  })
  test('Browser ohne Teilen: Laden in einem neuen Tab', async ({ page }) => {
    expect(await menu(page, { shares: false, app: false })).toEqual(['Laden', 'Als Profilbild verwenden', 'Löschen'])
    await expect(page.getByRole('menuitem', { name: 'Laden' })).toHaveAttribute('target', '_blank')
  })
  test('Installierte App ohne Teilen: keins von beiden', async ({ page }) => {
    expect(await menu(page, { shares: false, app: true })).toEqual(['Als Profilbild verwenden', 'Löschen'])
  })
})
