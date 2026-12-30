import { SAYS } from '@/version'
import type { Page } from '@playwright/test'
import { asAnybody, expect, newPerson, openApp, test } from './app'
import { MAIL, PASSWORD, token } from './server'

/* Being signed in without the password (src/model/door.ts, src/server/sessions.ts). */

/** Everything this browser keeps that a copy of it would hold. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done, no) => {
      const r = indexedDB.open('sessions')
      r.onsuccess = () => done(r.result)
      r.onerror = () => no(r.error)
    })
    const rows = await new Promise<{ session: string; keys: CryptoKeyPair }[]>((done) => {
      const r = db.transaction('sessions').objectStore('sessions').getAll()
      r.onsuccess = () => done(r.result)
    })
    db.close()
    return { local: JSON.stringify({ ...localStorage }), sessions: rows.map((r) => r.session), canBeCopied: rows.some((r) => r.keys.privateKey.extractable) }
  })
const headers = () => ({ 'x-access-key': token(), ...SAYS })

test('Anmelden, neu laden, und nirgends steht das Passwort', async ({ page }) => {
  await asAnybody(page)
  await page.goto('/')
  await page.getByLabel('E-Mail').fill(MAIL)
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.locator('input[type=password]').press('Enter')
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await expect.poll(async () => (await kept(page)).sessions.length).toBe(1)
  const now = await kept(page)
  expect(now.local).not.toContain(PASSWORD)
  expect(now.canBeCopied).toBe(false)
  await page.reload()
  await page.waitForTimeout(1500)
  await expect(page.locator('input[type=password]')).toHaveCount(0)
})

test('Ein Passwort aus einer alten Version wird zur Sitzung; anderswo beendet, ist der Browser abgemeldet und behält seine Daten', async ({ page, request }) => {
  const { id, name } = await newPerson('Frieda')
  // openApp leaves the password as versions before did
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await openApp(page, id, { open: { kind: 'things', ids: [id] } })
  await expect(page.getByText(name).first()).toBeVisible()
  await expect.poll(async () => (await kept(page)).local).not.toContain(PASSWORD)
  expect(asked.filter((u) => u.includes(PASSWORD))).toEqual([])
  const { sessions } = await kept(page)
  await request.post('/api/session/end', { headers: headers(), data: { id: sessions[0] } })
  await expect(page.getByText('Nicht mehr angemeldet')).toBeVisible({ timeout: 20_000 })
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.locator('input[type=password]').press('Enter')
  await expect(page.getByText(name).first()).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.locator('input[type=password]')).toHaveCount(0)
})
