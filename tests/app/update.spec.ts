import { createServer, request, type IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { getThing, liveThings } from '@/model/ops'
import type { Release } from '@/model/changelog'
import { KIND } from '@/model/schema'
import { expect, newPerson, openApp, ready, test as base } from './app'
import { device, PORT } from './server'
import type { Page } from '@playwright/test'

let version = ''
/** Files for which the service worker gets the start page instead, as while a new version is published: how often. */
let mixedUp = 0
const text = (t: string) => ({ 'de-DE': t, 'en-GB': t })
/** What is new, and what this app has already. */
const NEWS: Release[] = [
  { version: '98.1.0', summary: text('Kurz gesagt'), changes: [{ area: 'map', text: text('Neue Karte') }, { area: 'security', text: text('Sicherer') }] },
  { version: '0.9.0', summary: text('Von früher'), changes: [{ area: 'map', text: text('Alte Karte') }] },
]
/** The server at an address of its own, where a new version of the app comes out with `version`. */
const test = base.extend({
  baseURL: async ({}, run) => {
    const ask = (req: IncomingMessage) => request({ port: PORT, host: 'localhost', path: req.url, method: req.method, headers: req.headers })
    const server = createServer((req, res) => {
      if (req.url?.includes('/server.worker-') && req.headers['sec-fetch-dest'] === 'empty' && mixedUp-- > 0) req.url = '/'
      // unpacked and whole, to write below it
      if (req.url === '/sw.js') for (const key of ['if-none-match', 'accept-encoding']) delete req.headers[key]
      req.pipe(
        ask(req).on('response', (from) => {
          if (req.url === '/changelog.json') return void (from.resume(), res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(NEWS)))
          if (req.url !== '/sw.js' || !version) return void from.pipe(res.writeHead(from.statusCode!, from.headers))
          res.writeHead(200, { 'content-type': 'text/javascript' })
          from.on('end', () => res.end(version)).pipe(res, { end: false })
        }),
      )
    })
    const open = new Set<Socket>()
    server.on('connection', (s: Socket) => open.add(s))
    server.on('upgrade', (req, socket: Socket) => {
      ask(req)
        .on('upgrade', (res, to: Socket, first: Buffer) => {
          socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(res.headers).map(([k, v]) => `${k}: ${String(v)}`).join('\r\n')}\r\n\r\n`)
          // what the server said right away came along with its yes
          if (first.length) socket.write(first)
          to.pipe(socket).pipe(to)
          for (const s of [to, socket]) s.on('error', () => (to.destroy(), socket.destroy()))
        })
        .on('error', () => socket.destroy())
        .end()
    })
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
    await run(`http://localhost:${(server.address() as AddressInfo).port}`)
    for (const s of open) s.destroy()
    server.close()
  },
})

// on the phone what is new lies over the settings, all else is the same
test.skip(({ isMobile }) => isMobile)

test('Ein Update zeigt, was noch nicht übertragen ist, und behält es', async ({ page, context }) => {
  version = ''
  await page.clock.install()
  const { id, name } = await newPerson('Nora')
  await openApp(page, id, { open: { kind: 'things', ids: [id] } })
  await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await ready(page)

  const settings = () => page.getByTitle(/Einstellungen/).first().click()
  version = '\n// 2'
  await settings()
  await page.getByRole('menuitem', { name: /^Benachrichtigungen/ }).click()
  const list = page.getByRole('dialog', { name: 'Benachrichtigungen' })
  await expect(list.getByRole('button', { name: 'Aktualisieren' })).toBeVisible({ timeout: 15_000 })
  await expect(list.getByText('neu ist 98.1.0')).toBeVisible()
  await list.getByRole('button', { name: 'Was ist neu' }).click()
  await expect(list.getByRole('listitem')).toHaveText(['Sicherer', 'Neue Karte'])
  await list.getByRole('button', { name: 'Schließen' }).click()
  // the next time the app is opened it asks by itself
  await page.reload()
  await ready(page)
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByText('Alles übertragen')).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole('heading', { name: 'Version 98.1.0' })).toBeVisible()
  await expect(dialog.getByRole('listitem')).toHaveText(['Sicherer', 'Neue Karte'])
  await dialog.getByRole('button', { name: 'Später' }).click()

  await context.setOffline(true)
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).first().click()
  await page.getByRole('menuitem', { name: 'Organisation' }).click()
  await page.clock.fastForward('01:01:00')
  await expect(dialog.getByText('1 Änderung noch nicht übertragen')).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByText('Organisation ohne Namen')).toBeVisible()
  await expect(dialog.getByText('gespeichert')).toBeVisible()

  const reloaded = page.waitForEvent('load')
  await dialog.getByRole('button', { name: 'Jetzt aktualisieren' }).click()
  await reloaded
  await context.setOffline(false)
  const arrived = async () => {
    const d = await device()
    const mine = liveThings(d.doc, KIND.org).filter(([x]) => getThing(d.doc, x)!.get('createdBy') === id).length
    await d.close()
    return mine
  }
  await expect.poll(arrived, { timeout: 20_000 }).toBe(1)
})

test('App und Server auf dem Computer sind ein Update mit einem Knopf', async ({ page }) => {
  version = ''
  // what the app for the computer gives its window (src/desktop/bridge.ts); its server can't be loaded, so nothing starts anew and the page has to go on by itself
  await page.addInitScript(() => {
    const phase = () => localStorage.getItem('test-server') ?? 'none', heard: ((s: unknown) => void)[] = []
    const state = () => ({ settings: { server: false, atLogin: false }, version: '0.8.0', commit: '', shell: 1, platform: 'darwin', update: { phase: phase(), version: phase() === 'ready' ? '98.1.0' : undefined, at: 1 } })
    const say = (next: string) => (localStorage.setItem('test-server', next), heard.forEach((f) => f(state())))
    Object.assign(globalThis, {
      contactsDesktop: {
        state: async () => state(),
        onState: (f: (s: unknown) => void) => (heard.push(f), () => {}),
        do: async (what: string) => {
          // it is only found once somebody takes the update
          if (what === 'search-update' && localStorage.getItem('test-out') && phase() === 'none') say('ready')
          if (what !== 'take-update') return
          localStorage.setItem('test-taken', String(Number(localStorage.getItem('test-taken') ?? 0) + 1))
          say('loading')
          await new Promise((r) => setTimeout(r, 500))
          say('failed')
        },
      },
    })
  })
  const { id } = await newPerson('Mira')
  await openApp(page, id)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await ready(page)
  version = '\n// 2'
  await page.evaluate(() => localStorage.setItem('test-out', '1'))
  await page.reload()
  await ready(page)
  const dialog = page.getByRole('alertdialog')
  await expect(dialog.getByRole('heading', { name: 'Version 98.1.0' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole('button')).toHaveText(['Jetzt aktualisieren', 'Später'])
  await dialog.getByRole('button', { name: 'Jetzt aktualisieren' }).click()
  // the new page has taken over
  const waits = () => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting).catch(() => true)
  await expect.poll(waits, { timeout: 15_000 }).toBe(false)
  await ready(page)
  expect(await page.evaluate(() => [localStorage.getItem('test-taken'), localStorage.getItem('test-server')])).toEqual(['1', 'failed'])
  await expect(dialog).toHaveCount(0)
})

/** What the service worker kept of the program with the database in it. */
const keptServer = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready
    for (const name of await caches.keys())
      for (const file of await (await caches.open(name)).keys()) if (file.url.includes('/server.worker-')) return (await caches.match(file))!.headers.get('content-type')
  })

test('Mitten in einer Veröffentlichung geladen: keine falsche Datei wird behalten', async ({ page }) => {
  version = ''
  mixedUp = 1
  const { id } = await newPerson('Edda')
  await openApp(page, id)
  await expect.poll(() => keptServer(page), { timeout: 20_000 }).toMatch(/javascript/)
  expect(mixedUp).toBeLessThan(1)
  await page.reload()
  await ready(page)
})

test('Eine falsche Datei von früher: das nächste Update repariert die App von selbst', async ({ page }) => {
  version = ''
  mixedUp = 0
  const { id } = await newPerson('Jarle')
  await openApp(page, id)
  await expect.poll(() => keptServer(page), { timeout: 20_000 }).toMatch(/javascript/)
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const file of await cache.keys()) if (file.url.includes('/server.worker-')) await cache.put(file, new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
    }
  })
  await page.reload()
  await expect(page.getByText('Die App ist nicht ganz geladen')).toBeVisible({ timeout: 15_000 })
  version = '\n// 2'
  await page.reload()
  await ready(page)
  expect(await keptServer(page)).toMatch(/javascript/)
})
