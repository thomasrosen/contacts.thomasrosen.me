import { createFact } from '@/model/facts'
import { EMPTY_FILTER } from '@/model/filter'
import { addProp, getThing, val } from '@/model/ops'
import type { Locator, Page } from '@playwright/test'
import { expect, newName, newPerson, openApp, reopenApp, test } from './app'
import { device } from './server'

/** Holds something with a finger until its menu is there. */
async function hold(page: Page, what: Locator, right = 0.5) {
  // not below the search, and not while the list still fills
  await what.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const place = async () => JSON.stringify(await what.boundingBox())
  await expect.poll(async () => (await place()) === (await page.waitForTimeout(400), await place())).toBe(true)
  const { x, y, width, height } = (await what.boundingBox())!, cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width * right, y: y + height / 2 }] })
  await expect(page.locator('[data-slot=menu-content]')).toBeVisible()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
/** Opens the menu of a fact: with the button, on the phone by holding it, far from its words, which are somebody of their own: Chromium takes a finger near them for one on them. */
async function openMenu(page: Page, row: Locator, isMobile: boolean) {
  const more = row.getByRole('button', { name: 'Mehr' }), time = row.locator('time').first()
  if (!isMobile) return more.click()
  await expect(time).toBeVisible()
  await expect(more).toBeHidden()
  await hold(page, time.locator('xpath=..'), 0.9)
}

/** Marks words in an open text, as with the mouse or a finger. */
const markWords = (text: Locator, words: string) =>
  text.evaluate((el, words) => {
    el.focus()
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const at = n.nodeValue!.indexOf(words)
      if (at >= 0) return getSelection()!.setBaseAndExtent(n, at, n, at + words.length)
    }
    throw new Error(`${words} is not there`)
  }, words)
// with words marked, the bar at the bottom links them; the button below the text links all of it
/** The document that is open, its text and what stands below. */
const opened = (page: Page) => ({ sheet: page.locator('[data-document]'), text: page.locator('[data-document] .cm-content') })
const back = (page: Page) => page.getByRole('button', { name: /^Zurück zu/ }).click()

test('Beim Fakt sagen, wer gemeint ist, und Wörter markieren und verknüpfen', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), vera = await newPerson('Vera')
  await openApp(page, me.id, { view: 'facts' })
  const input = page.getByRole('textbox', { name: 'Neuer Fakt, @ für Namen' })
  const mark = newName()
  await input.fill(`Seine Eltern essen gern Spargel ${mark}`)
  await page.getByRole('button', { name: 'Speichern' }).click()

  // nobody knows who is meant: it opens by itself
  const { sheet, text } = opened(page)
  await expect(sheet.getByText('Wer sind „Eltern“?')).toBeVisible()
  const ask = sheet.locator('div').filter({ hasText: /^Wer sind „Eltern“\?/ }).last()
  await ask.getByRole('button', { name: 'Suchen' }).click()
  const picker = page.locator('[data-slot=popover-content]')
  for (const who of [jonas, vera]) {
    await picker.getByRole('textbox', { name: 'Suchen' }).fill(who.name)
    await picker.getByRole('button', { name: who.name }).first().click()
  }
  await page.keyboard.press('Escape')
  await expect(ask.getByRole('button', { name: jonas.name, pressed: true })).toBeVisible()
  await expect(ask.getByRole('button', { name: vera.name, pressed: true })).toBeVisible()

  // words are marked with the mouse or the finger and linked like in every document
  await markWords(text, 'essen')
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).last().click()
  await picker.getByRole('button', { name: 'Ding' }).click()
  await back(page)

  const row = page.locator('p', { hasText: mark })
  await expect(row.getByRole('button', { name: 'Eltern' })).toHaveAttribute('title', `${jonas.name}, ${vera.name}`)
  await expect(row.getByRole('button', { name: 'essen' })).toHaveAttribute('title', 'essen')
})

test('Auf einer Seite stehen die wichtigsten Fakten, die Liste zeigt alle in derselben Reihenfolge', async ({ page, isMobile }) => {
  // at the top of the list: with everybody the other tests made, it doesn't draw the ones further down
  const me = await newPerson('Mira'), aaron = await newPerson('Aaron')
  const d = await device(), mark = newName()
  for (const what of ['Käse', 'Tee', 'Rudern', 'Schach', 'Oliven', 'Narnia']) createFact(d.doc, me.id, { text: `${aaron.name} mag ${what} ${mark}` })
  const soon = new Date(Date.now() + 5 * 86_400_000)
  createFact(d.doc, me.id, { text: `${aaron.name} will am ${soon.getDate()}.${soon.getMonth() + 1}.${soon.getFullYear()} den Narnia-Film schauen ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'contacts' })
  await page.getByRole('button', { name: aaron.name }).first().click()
  const rows = page.locator('p', { hasText: mark })
  await expect(rows).toHaveCount(5)
  await expect(rows.first()).toContainText('Narnia-Film schauen')
  await expect(rows.first().getByRole('button', { name: /^\d+\.\d+\.\d{4}$/ })).toHaveCount(1)
  const first = await rows.allInnerTexts()

  // a line of its own stays one
  const input = page.getByRole('textbox', { name: 'Fakt hinzufügen' })
  await input.fill(`${aaron.name} kocht gern\nund oft ${mark}`)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(rows.first()).toContainText('und oft')
  await expect(rows).toHaveCount(6)

  await page.getByRole('button', { name: 'Alle 8 zeigen' }).click()
  // on a computer they stand small next to the person
  const list = page.locator(isMobile ? '[data-role=big]' : '[data-role=small]').locator(rows)
  await expect(list).toHaveCount(8)
  const all = await list.allInnerTexts()
  expect(all.filter((x) => first.includes(x))).toEqual(first)
})

test('Aus „ein Kind namens Peter“ wird mit einem Tipp eine Person mit Verbindung und dem Fakt als Quelle', async ({ page }) => {
  const me = await newPerson('Mira'), vera = await newPerson('Vera'), peter = newName()
  await openApp(page, me.id, { view: 'facts' })
  await page.getByRole('textbox', { name: 'Neuer Fakt, @ für Namen' }).fill(`${vera.name} hat ein Kind namens ${peter}`)
  await page.getByRole('button', { name: 'Speichern' }).click()
  const row = page.locator('[data-fact]').filter({ hasText: peter })
  const offer = row.locator('[data-suggestion]')
  await expect(offer).toContainText(`${peter}Neue Person • Kind von ${vera.name}`)
  await expect(row.locator('time')).toContainText('Mira')
  await row.getByRole('button', { name: 'Ja' }).click()
  await expect(row.getByRole('button', { name: 'Ja' })).toHaveCount(0)
  await row.getByRole('button', { name: peter }).click()
  // on the page of the new one: where it is from
  await page.getByRole('button', { name: 'Quellen' }).filter({ visible: true }).last().click()
  await expect(page.locator('[data-slot=popover-content]').getByText(`${vera.name} hat ein Kind namens ${peter}`)).toBeVisible()
})

test('Ein Satz mit Fragezeichen wird gespeichert, und ein Wort lässt sich mit dem Datum einer Person verknüpfen', async ({ page, isMobile }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), mark = newName()
  const d = await device()
  addProp(d.doc, me.id, getThing(d.doc, jonas.id)!, 'date', { label: 'Geburtstag', value: '1995-05-12' })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { factShow: 'linked' } })
  await page.getByRole('textbox', { name: 'Neuer Fakt, @ für Namen' }).fill(`Danach ist ${jonas.name} mit ${mark} in die Gartenstraße 53? umgezogen?`)
  await page.getByRole('button', { name: 'Speichern' }).click()
  const { sheet, text } = opened(page), row = page.locator('[data-fact]').filter({ hasText: mark }).first()
  await expect(row.or(text).first()).toBeVisible()
  if (!(await sheet.count())) {
    await openMenu(page, row, isMobile)
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  }
  const picker = page.locator('[data-slot=popover-content]')
  await expect(text).toContainText('Danach')
  await markWords(text, 'Danach')
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).last().click()
  await picker.getByRole('button', { name: 'Datum' }).click()
  await picker.getByRole('button', { name: `Geburt von ${jonas.name}` }).click()
  await back(page)
  await expect(page.locator('p', { hasText: mark }).getByRole('button', { name: 'Danach' })).toHaveAttribute('title', new RegExp(`^Geburt von ${jonas.name}`))
})

test('Ein Fakt wird als Dokument bearbeitet: was dort steht, wird beim Schreiben gelesen und steht gleich im Fakt', async ({ page, isMobile }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), vera = await newPerson('Vera'), d = await device(), mark = newName()
  const id = createFact(d.doc, me.id, { text: `${jonas.name} spielt Schach ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mark }] } } })
  const row = page.locator(`[data-fact="${id}"]`), { sheet, text } = opened(page)
  await openMenu(page, row, isMobile)
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  await expect(text.locator('.fact-mark', { hasText: jonas.name })).toBeVisible()
  await expect(text).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(` mit ${vera.name}`)
  // somebody who is named is recognised at once
  await expect(text.locator('.fact-mark', { hasText: vera.name })).toBeVisible()
  await expect(sheet.locator('time').first()).toContainText('Mira')
  await back(page)
  // the page took it over by itself, without waiting for the server
  await expect(row).toContainText(`${mark} mit ${vera.name}`, { timeout: 3000 })
  await expect(row.getByRole('button', { name: jonas.name })).toBeVisible()
  await expect(row.getByRole('button', { name: vera.name })).toBeVisible()
})

test('Ein Fakt hat überall dasselbe Menü, auch als Kachel', async ({ page, isMobile }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), d = await device(), mark = newName()
  const id = createFact(d.doc, me.id, { text: `${jonas.name} spielt Schach ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mark }] } } })
  const row = page.locator(`[data-fact="${id}"]`), items = page.locator('[data-slot=menu-content]').getByRole('menuitem'), { text } = opened(page)
  const all = ['Auswählen', 'Bearbeiten', 'Bereiche', 'Löschen', 'Hilfe']
  await openMenu(page, row, isMobile)
  await expect(items).toHaveText(all)
  await page.keyboard.press('Escape')
  await expect(items).toHaveCount(0)
  if (!isMobile) {
    await row.locator('time').first().click({ button: 'right' })
    await expect(items).toHaveText(all)
    await page.keyboard.press('Escape')
    await expect(items).toHaveCount(0)
  }
  // a click beside the names opens it
  await expect(async () => {
    await row.locator('time').first().click()
    await expect(text).toContainText(mark, { timeout: 3000 })
  }).toPass()

  await back(page)
  await reopenApp(page, { grids: { facts: { as: 'tiles' } } })
  const tile = page.locator(`button[data-pick="${id}"]`)
  await expect(tile).toBeVisible()
  if (isMobile) await hold(page, tile)
  else await tile.click({ button: 'right' })
  await items.filter({ hasText: 'Bearbeiten' }).click()
  await expect(text).toContainText(mark)
  await expect(text).toBeFocused()
})

test('Eine frühere Fassung eines Fakts ist zu sehen und lässt sich zurückholen, auch im Fakt', async ({ page, isMobile }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), d = await device(), mark = newName()
  const id = createFact(d.doc, jonas.id, { text: `Jonas spielt Schach ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mark }] } } })
  const row = page.locator(`[data-fact="${id}"]`), { text } = opened(page)
  await openMenu(page, row, isMobile)
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  await expect(text).toBeFocused()
  // somebody else goes on with it: what it said before is kept
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' im Verein')
  await page.waitForTimeout(1500)
  if (isMobile) await page.getByRole('button', { name: 'Fertig' }).click()
  const older = page.getByRole('button', { name: 'Frühere Fassungen zeigen' })
  if (!(await older.count())) await page.getByRole('button', { name: 'Angaben' }).click()
  await older.click()
  const history = page.getByRole('button', { name: new RegExp(`\\d{4}.*${jonas.name}`) }).last()
  await history.click()
  await expect(page.getByRole('dialog').getByText(`Jonas spielt Schach ${mark}`)).toBeVisible()
  await page.getByRole('button', { name: 'Wiederherstellen' }).click()
  await expect(text).toContainText(mark)
  await expect(text).not.toContainText('im Verein')
  // the fact in the address book says it again, too
  await expect.poll(async () => {
    const now = await device(), said = val(getThing(now.doc, id), 'text')
    await now.close()
    return said
  }, { timeout: 20_000 }).toBe(`Jonas spielt Schach ${mark}`)
})
