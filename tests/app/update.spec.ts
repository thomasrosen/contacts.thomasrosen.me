import { createServer, request, type IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { getThing, liveThings } from '@/model/ops'
import type { Release } from '@/model/changelog'
import { KIND } from '@/model/schema'
import { expect, newPerson, openApp, ready, test as base } from './app'
import { device, PORT } from './server'

let version = ''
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
        .on('upgrade', (res, to: Socket) => {
          socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(res.headers).map(([k, v]) => `${k}: ${String(v)}`).join('\r\n')}\r\n\r\n`)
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
