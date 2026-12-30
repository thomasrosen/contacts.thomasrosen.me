import type { DesktopState } from '@/desktop/bridge'
import { VERSION } from '@/version'
import { expect, openApp, newPerson, test } from './app'
import { MAIL, PASSWORD } from './server'

/* The app for the computer, made up here: its server is signed out at another one. The real one is in desktop/test.mjs. */

test('Neu verbinden meldet auch den Server auf dem Computer an', async ({ page }) => {
  const mira = await newPerson('Mira'), other = 'http://localhost:4799'
  const said: object[] = []
  let connected = false, ready = false
  const state = () => ({ settings: { server: true, atLogin: false }, version: VERSION, commit: 'x', shell: 1, platform: 'darwin', update: { phase: 'none' }, report: { state: ready ? 'running' : 'starting', id: 'rechner', name: 'Testrechner', database: 'local', port: 4798, folder: '/Fotos', signedIn: false, cloud: other, servers: [{ url: other, id: 'andere', name: 'Cloud', kind: 'relay', connected }], lines: connected ? [{ text: '', key: 'archive.cloud-connected', values: { name: 'Cloud' } }] : [{ text: '', key: 'archive.cloud-rejected', values: { name: 'Cloud' }, bad: true }] } }) as unknown as DesktopState
  await page.exposeFunction('__state', state)
  await page.exposeFunction('__set', (change: object) => {
    said.push(change)
    setTimeout(() => (connected = true), 1500)
    return ''
  })
  await page.addInitScript(() => {
    const g = globalThis as unknown as { __state: () => Promise<DesktopState>; __set: (c: object) => Promise<string>; contactsDesktop: object }
    g.contactsDesktop = { state: () => g.__state(), setServer: (c: object) => g.__set(c), do: async () => {}, ticket: async () => 'x', setApp: async () => {}, chooseFolder: async () => undefined, onState: (f: (s: DesktopState) => void) => void setInterval(() => void g.__state().then(f), 300) }
  })
  // the other server is the one of the tests, at another address
  await openApp(page, mira.id)
  await page.route(/localhost:4798/, (route) => route.abort())
  await page.route(`${other}/**`, async (route) => {
    const req = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const path = new URL(req.url()).pathname
    if (path === '/api/session') {
      const { mail, password } = req.postDataJSON() as { mail: string; password: string }
      return mail === MAIL && password === PASSWORD ? route.fulfill({ headers, json: { session: 's', token: 't', until: Date.now() + 1_800_000, server: { id: 'andere', name: 'Cloud', kind: 'relay' } } }) : route.fulfill({ status: 401, headers, json: {} })
    }
    return route.fulfill({ headers, json: {} })
  })
  ready = true
  await page.getByTitle(/Einstellungen$/).first().click()
  await expect(page.getByRole('menuitem', { name: 'Bei Cloud abgemeldet' })).toBeVisible()
  await page.getByRole('menuitem', { name: /Benachrichtigungen/ }).click()
  const dialog = page.getByRole('dialog'), again = dialog.getByRole('button', { name: 'Neu verbinden' })
  await again.click()
  // straight at the password
  await expect(dialog.getByLabel('Passwort')).toBeVisible()
  await dialog.getByLabel('E-Mail').fill(MAIL)
  await dialog.getByLabel('Passwort').fill('falsch')
  await again.click()
  await expect(dialog.getByRole('alert')).toContainText('Passwort falsch')
  expect(said).toEqual([])
  await dialog.getByLabel('Passwort').fill(PASSWORD)
  await again.click()
  await expect(dialog.getByText('Verbindet …')).toBeVisible()
  await expect(dialog.getByRole('status').filter({ hasText: 'verbunden' })).toBeVisible()
  expect(said).toEqual([{ folder: '/Fotos', server: other, 'server-mail': MAIL, 'server-password': PASSWORD }])
})
