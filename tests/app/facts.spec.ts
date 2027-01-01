import { KIND } from '@/model/schema'
import { createFact } from '@/model/facts'
import { EMPTY_FILTER } from '@/model/filter'
import { addProp, createThing, getThing } from '@/model/ops'
import { expect, newName, newPerson, openApp, test } from './app'
import { device } from './server'

test('Beim Fakt sagen, wer gemeint ist, und Wörter markieren und verknüpfen', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), vera = await newPerson('Vera')
  await openApp(page, me.id, { view: 'facts' })
  const input = page.getByRole('textbox', { name: 'Neuer Fakt, @ für Namen' })
  const mark = newName()
  await input.fill(`Seine Eltern essen gern Spargel ${mark}`)
  await page.getByRole('button', { name: 'Speichern' }).click()

  // nobody knows who is meant: it opens by itself
  const edit = page.locator('[data-fact-edit]')
  await expect(edit.getByText('Wer sind „Eltern“?')).toBeVisible()
  const ask = edit.locator('div').filter({ hasText: /^Wer sind „Eltern“\?/ }).last()
  await ask.getByRole('button', { name: 'Suchen' }).click()
  const picker = page.locator('[data-slot=popover-content]')
  for (const who of [jonas, vera]) {
    await picker.getByRole('textbox', { name: 'Suchen' }).fill(who.name)
    await picker.getByRole('button', { name: who.name }).first().click()
  }
  await page.keyboard.press('Escape')
  await expect(ask.getByRole('button', { pressed: true })).toContainText([jonas.name, vera.name])

  // words are marked with the mouse or the finger, then the search opens
  await edit.getByRole('textbox', { name: 'Fakt' }).evaluate((el) => {
    el.focus()
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const at = n.nodeValue!.indexOf('essen')
      if (at >= 0) getSelection()!.setBaseAndExtent(n, at, n, at + 5)
    }
  })
  await expect(picker.getByPlaceholder('„essen“ verknüpfen')).toBeVisible()
  await picker.getByRole('button', { name: 'Ding' }).click()
  await edit.getByRole('button', { name: 'Fertig' }).click()

  await expect(edit).toHaveCount(0)
  const row = page.locator('p', { hasText: mark })
  await expect(row.getByRole('button', { name: 'Eltern' })).toHaveAttribute('title', `${jonas.name}, ${vera.name}`)
  await expect(row.getByRole('button', { name: 'essen' })).toHaveAttribute('title', 'essen')
})

test('Beim Bearbeiten bleibt der Satz an derselben Stelle', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas')
  const d = await device(), mark = newName()
  createThing(d.doc, me.id, KIND.org, [{ key: 'name', value: `Radwerkstatt ${mark}` }])
  createFact(d.doc, me.id, { text: `${jonas.name} arbeitet seit 2021 in der Radwerkstatt ${mark} und repariert dort mit viel Geduld alte Fahrräder, Lampen und andere Dinge, die sonst niemand mehr haben will` })
  await d.close()
  // only this one: further down it would be scrolled up, so that the buttons below it can be seen
  await openApp(page, me.id, { view: 'facts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mark }] } } })
  const row = page.locator('p', { hasText: mark }).first()
  const lines = (el: HTMLElement | SVGElement) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    // from its own top: with many people in the book more is asked below it, and all of it is scrolled into sight
    const { top } = el.getBoundingClientRect()
    return [...range.getClientRects()].filter((r) => r.width > 1).map((r) => [Math.round(r.left), Math.round(r.top - top), Math.round(r.right)].join())
  }
  await expect(row).toBeVisible()
  const before = [...new Set(await row.evaluate(lines))]
  const height = await row.evaluate((el) => el.getBoundingClientRect().height)
  await page.locator('div', { has: row }).last().getByRole('button', { name: 'Mehr' }).or(row.locator('xpath=../..').getByRole('button', { name: 'Mehr' })).first().click()
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  const line = page.locator('[data-fact-edit] .cm-line')
  await expect(line.locator('[data-at]').first()).toBeVisible()
  expect([...new Set(await line.evaluate(lines))]).toEqual(before)
  expect(await line.evaluate((el) => el.getBoundingClientRect().height)).toBe(height)
})

test('Auf einer Seite stehen die wichtigsten Fakten, die Liste zeigt alle in derselben Reihenfolge', async ({ page, isMobile }) => {
  // at the top of the list: with everybody the other tests made, it doesn't draw the ones further down
  const me = await newPerson('Mira'), aaron = await newPerson('Aaron')
  const d = await device(), mark = newName()
  for (const what of ['Käse', 'Tee', 'Rudern', 'Schach', 'Oliven', 'Narnia']) createFact(d.doc, me.id, { text: `${aaron.name} mag ${what} ${mark}` })
  const soon = new Date(Date.now() + 5 * 86_400_000)
  createFact(d.doc, me.id, { text: `${aaron.name} will am ${soon.getDate()}.${soon.getMonth() + 1}.${soon.getFullYear()} den Narnia-Film schauen ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'contacts', ui: { partsHidden: ['fact'] } })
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

test('Ein Satz mit Fragezeichen wird gespeichert, und ein Wort lässt sich mit dem Datum einer Person verknüpfen', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), mark = newName()
  const d = await device()
  addProp(d.doc, me.id, getThing(d.doc, jonas.id)!, 'date', { label: 'Geburtstag', value: '1995-05-12' })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { factShow: 'linked' } })
  await page.getByRole('textbox', { name: 'Neuer Fakt, @ für Namen' }).fill(`Danach ist ${jonas.name} mit ${mark} in die Gartenstraße 53? umgezogen?`)
  await page.getByRole('button', { name: 'Speichern' }).click()
  const row = page.locator('[data-fact], [data-fact-edit]').filter({ hasText: mark }).first()
  await expect(row).toBeVisible()
  if (!(await page.locator('[data-fact-edit]').count())) {
    await row.getByRole('button', { name: 'Mehr' }).click()
    await page.getByRole('menuitem', { name: 'Bearbeiten' }).click()
  }
  const edit = page.locator('[data-fact-edit]'), picker = page.locator('[data-slot=popover-content]')
  await edit.getByRole('textbox', { name: 'Fakt' }).evaluate((el) => {
    el.focus()
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue!.includes('Danach')) getSelection()!.setBaseAndExtent(n, 0, n, 6)
  })
  await picker.getByRole('button', { name: 'Datum' }).click()
  await picker.getByRole('button', { name: `Geburt von ${jonas.name}` }).click()
  await edit.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.locator('p', { hasText: mark }).getByRole('button', { name: 'Danach' })).toHaveAttribute('title', new RegExp(`^Geburt von ${jonas.name}`))
})

test('Ein Fakt lässt sich als Dokument öffnen, und was dort geschrieben wird, steht im Fakt', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), d = await device(), mark = newName()
  createFact(d.doc, me.id, { text: `${jonas.name} spielt Schach ${mark}` })
  await d.close()
  await openApp(page, me.id, { view: 'facts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mark }] } } })
  const row = page.locator('[data-fact]', { hasText: mark })
  await row.getByRole('button', { name: 'Mehr' }).click()
  await page.getByRole('menuitem', { name: 'Als Dokument öffnen' }).click()
  const text = page.locator('[data-document] .cm-content')
  await expect(text.locator('.fact-mark', { hasText: jonas.name })).toBeVisible()
  await text.focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' im Verein')
  // the server carries it over a moment later
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: /^Zurück/ }).click()
  await expect(row).toContainText(`${mark} im Verein`, { timeout: 20_000 })
  await expect(row.getByRole('button', { name: jonas.name })).toBeVisible()
})
