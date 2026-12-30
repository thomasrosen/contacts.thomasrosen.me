import { test as base, expect, type Page } from '@playwright/test'
import type { MainView, Selection } from '@/context'
import { KIND } from '@/model/schema'
import type { Media, MediaCreate, MediaProps } from '@/model/media'
import type { UiState } from '@/state/ui'
import { createEvent } from '@/model/events'
import { addLink, addProp, createThing, getThing, setDate, setVal } from '@/model/ops'
import { api, device, MAIL, PASSWORD, URL as SERVER } from './server'

export { expect }

/**
 * A page that never leaves this machine (no map, no address search), and a test that fails as soon
 * as something in the app crashes.
 */
export const test = base.extend<{ outside: void }>({
  outside: [
    async ({ context, page }, use) => {
      const crashes: string[] = []
      page.on('pageerror', (err) => crashes.push(err.stack ?? String(err)))
      // something the app needs that its own rules forbid (`safeHeaders` in scripts/boot.ts)
      page.on('console', (m) => m.type() === 'error' && /Content Security Policy/i.test(m.text()) && crashes.push(m.text()))
      await context.route((url) => url.hostname !== 'localhost' || /^\/api\/(geo|place-link|snapchat)/.test(url.pathname), (route) => route.abort())
      await use()
      expect(crashes).toEqual([])
      await expect(page.getByText(CRASHED)).toHaveCount(0)
    },
    { auto: true },
  ],
})
/** What the app says when a part of it could not be drawn. */
const CRASHED = 'Da ist etwas schiefgegangen'

let n = 0
/** A family name nobody else has: all tests share one address book. */
export const newName = () => `Test${Date.now().toString(36)}${process.pid.toString(36)}${n++}`

/** A new person on another device, already with everybody. */
export async function newPerson(given: string, family = newName()) {
  const d = await device()
  const id = createThing(d.doc, 'test', KIND.person, [{ key: 'givenName', value: given }, { key: 'familyName', value: family }])
  await d.close()
  return { id, name: `${given} ${family}` }
}

/** A person with a family, a job, an address and an event, so that every view has something to show. */
export async function newFamily() {
  const d = await device()
  const family = newName(), me = 'test', doc = d.doc
  const person = (givenName: string, birthday: string) => {
    const id = createThing(doc, me, KIND.person, [{ key: 'givenName', value: givenName }, { key: 'familyName', value: family }])
    addProp(doc, me, getThing(doc, id)!, 'date', { label: 'Geburtstag', value: birthday })
    return id
  }
  const org = (name: string) => createThing(doc, me, KIND.org, [{ key: 'name', value: `${name} ${family}` }])
  const anna = person('Anna', '1990-10-04'), mother = person('Maria', '1960'), brother = person('Ben', '--02-29')
  addLink(doc, me, mother, anna, 'parent', 'ab')
  addLink(doc, me, mother, brother, 'parent', 'ab')
  addProp(doc, me, getThing(doc, anna)!, 'adr', { label: 'Privat', extra: { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', country: 'DE', lat: '50.938', lon: '6.957' } })
  const company = org('Firma'), department = org('Abteilung')
  addLink(doc, me, department, company, 'part-of', 'ab')
  addLink(doc, me, anna, department, 'works-at', 'ab')
  const party = getThing(doc, createEvent(doc, me))!
  setVal(doc, me, party, 'title', `Feier ${family}`)
  setDate(doc, me, party, 'start', '2026-12-31T21:00')
  setDate(doc, me, party, 'end', 'T03:00')
  await d.close()
  return { id: anna, name: `Anna ${family}`, family }
}

/** The smallest picture there is. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** A photo in the library that was taken at a spot. */
export async function newPhoto(title: string, [lng, lat]: [number, number], file: Buffer<ArrayBuffer> = PIXEL, size: { w: number; h: number } = { w: 1, h: 1 }, more: MediaProps = {}, type = 'image/png') {
  const id = crypto.randomUUID()
  const entry: MediaCreate = { by: 'test', at: Date.now(), name: `${title}.${type.split('/')[1]}`, mime: type, size: file.length, hash: id, ...size, props: { title, geo: `${lat},${lng}`, ...more }, links: [] }
  const made = await fetch(SERVER + api(`/media/${id}`), { method: 'POST', body: JSON.stringify(entry) })
  const sent = await fetch(SERVER + api(`/media/${id}/file`), { method: 'PUT', body: file })
  if (!made.ok || !sent.ok) throw new Error(`Photo: ${made.status}, ${sent.status}`)
  return id
}

/** All tests share one account: who uses the app is said by the test, and not by the server. */
export const asAnybody = (page: Page) =>
  page.route('**/api/session', async (route) => {
    const res = await route.fetch(), { person: _, ...session } = (await res.json().catch(() => ({}))) as { person?: string }
    await route.fulfill(res.ok() ? { response: res, json: session } : { response: res })
  })

/** Opens the app signed in as `who` (empty: nobody yet), at a view or with something in the panel, without clicking there. */
export async function openApp(page: Page, who: string, at: { view?: MainView; open?: Selection; /** anything else of state/ui.ts */ ui?: Partial<UiState>; /** whose account, if not the one of all tests (`account` in server.ts) */ mail?: string } = {}) {
  // the grid shows everything, everybody of all tests first: a test that opens it is about files, unless it says otherwise
  const ui = { version: 1, state: { ...(at.view && { mainView: at.view, listOpen: false }), ...(at.view === 'documents' && { partsHidden: NO_FILES }), ...(at.open && { history: [at.open] }), ...at.ui } }
  await asAnybody(page)
  await page.addInitScript(
    ([key, mail, userId, ui]) => {
      if (localStorage.getItem('signed-in') ?? localStorage.getItem('key')) return // a reload: as the app left it
      localStorage.setItem('key', key)
      localStorage.setItem('mail', mail)
      if (userId) localStorage.setItem('userId', userId)
      localStorage.setItem('ui', ui)
    },
    [PASSWORD, at.mail ?? MAIL, who, JSON.stringify(ui)] as const,
  )
  await page.goto('/')
}

/** Everything in the grid that is no file. */
const NO_FILES = ['person', 'org', 'place', 'event', 'fact', 'topic', 'recipe', 'note']

/** Loads the app once more, as it left it apart from `ui`. Changed only when the page starts: the running app would write its own over it. */
export async function reopenApp(page: Page, ui: Partial<UiState>) {
  await page.addInitScript(
    ([once, ui]) => {
      if (sessionStorage.getItem(once)) return
      sessionStorage.setItem(once, '1')
      const kept = JSON.parse(localStorage.getItem('ui')!)
      localStorage.setItem('ui', JSON.stringify({ ...kept, state: { ...kept.state, ...JSON.parse(ui) } }))
    },
    [crypto.randomUUID(), JSON.stringify(ui)] as const,
  )
  await page.reload()
}

type Ask = (path: string, init?: { method?: string; body?: string }) => Promise<Response>
/** Waits until the app is open and can be asked. */
export const ready = (page: Page) => page.waitForFunction(() => 'contacts' in globalThis)
/** Asks the server of this browser (src/browser), as the app does. */
export async function askHere(page: Page, path: string, body?: unknown) {
  await ready(page)
  return page.evaluate(
    async ([path, body]) => {
      const res = await (globalThis as unknown as { contacts: { server: Ask } }).contacts.server(path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) })
      return { status: res.status, text: await res.text() }
    },
    [path, body] as const,
  )
}
/** The library as this browser has it. */
export const libraryHere = (page: Page) => allPages(async (since) => JSON.parse((await askHere(page, `/media?since=${since}`)).text))
/** Every photo and file in the cloud. */
export const libraryThere = () => allPages(async (since) => (await fetch(`${SERVER}${api('/media')}&since=${since}`)).json())
/** The entries come in pages. */
async function allPages(page: (since: number) => Promise<{ entries: Media[]; until: number; more: boolean }>) {
  const all: Media[] = []
  for (let since = 0, more = true; more; ) {
    const p = await page(since)
    all.push(...p.entries)
    ;({ until: since, more } = p)
  }
  return all
}
/** Whether that preview is in this browser. */
export const previewHere = async (page: Page, id: string, size: number) => (JSON.parse((await askHere(page, '/device/missing', { size, ids: [id] })).text) as string[]).length === 0
