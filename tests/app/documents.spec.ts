import type { UiState } from '@/state/ui'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createThing, getThing, propsOf, propValue, setVal } from '@/model/ops'
import { EMPTY_FILTER } from '@/model/filter'
import { KIND } from '@/model/schema'
import { expect, newFamily, newName, newPerson, newPhoto, openApp, test } from './app'
import { device } from './server'

test('Dateien stehen alle zusammen, die Suche lässt Dateitypen weg; von einem Foto geht es zurück zu den Dateien und wieder vor', async ({ page, isMobile }) => {
  const name = newName(), at: [number, number] = [7, 51], text = Buffer.from('Hallo'), none = { w: 0, h: 0 }
  await newPhoto(`${name} Zettel`, at, text, none, {}, 'text/plain')
  await newPhoto(`${name} Ton`, at, text, none, {}, 'audio/mp4')
  // as an older version of the app marked it
  const photo = await newPhoto(`${name} Bild`, at, undefined, undefined, { doc: true } as object)
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } } } })
  const paper = page.getByText(`${name} Zettel`), sound = page.getByText(`${name} Ton`)
  await expect(paper).toBeVisible()
  await expect(sound).toBeVisible()
  await expect(page.getByText(`${name} Bild`)).toBeVisible()

  await page.getByRole('button', { name: /^Anzeigen/ }).click()
  await page.getByRole('button', { name: /^Audio/ }).click()
  await expect(sound).toHaveCount(0)
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: /^Audio/ }).click()
  await expect(sound).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByText(`${name} Bild`).click()
  await expect(page.locator('[data-frame][data-now]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state)).toMatchObject({ mainView: 'files', openPhoto: photo })
  const viewer = page.locator('[data-photo-viewer]')
  await page.getByRole('button', { name: 'Zurück zu Dateien' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(paper).toBeVisible()
  // on the phone the steps forward stand in the menu of the views
  if (isMobile) {
    await page.getByRole('button', { name: 'Ansicht wechseln oder vor' }).click()
    await page.getByRole('menuitem', { name: `${name} Bild` }).click()
  } else await page.getByRole('button', { name: `Vor zu ${name} Bild` }).click()
  await expect(viewer).toBeVisible()
  // the same way with the keyboard, and after the app was loaded again
  await page.reload()
  await expect(page.locator('[data-frame][data-now]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(paper).toBeVisible()
})

test('Das Adressbuch zeigt zuerst nur Personen und Organisationen, mit „Anzeigen“ auch alles andere; ein Klick öffnet es daneben', async ({ page, isMobile }) => {
  test.skip(isMobile) // there everything opens as a page, as everywhere
  const { id, name, family } = await newFamily()
  await openApp(page, id, { view: 'contacts', ui: { filter: { query: family } as UiState['filter'] } })
  const part = (title: string) => page.getByRole('button', { name: new RegExp(`^${title}`), expanded: true })
  // at first everything stands together, without headings
  await expect(page.getByText(`Firma ${family}`)).toBeVisible()
  await expect(part('Personen')).toHaveCount(0)
  await expect(page.getByText(`Feier ${family}`)).toHaveCount(0)
  const options = page.getByRole('button', { name: /^Darstellung/ }), kinds = page.getByRole('button', { name: /^Anzeigen/ })
  await expect(kinds).toHaveAccessibleName('Anzeigen')
  const events = async () => {
    await kinds.click()
    await page.getByRole('button', { name: /^Termine/ }).click()
    await expect(page.getByText(`Feier ${family}`)).toBeVisible()
  }
  await events()
  // the button says how much is not as at first, and all of it goes back at once
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await expect(page.getByText(`Feier ${family}`)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await events()
  await page.keyboard.press('Escape')
  await expect(kinds).toHaveAccessibleName('Anzeigen, 1 geändert')

  // by label what has none is under its own
  const groupBy = async (by: string) => {
    await options.click()
    await page.locator('[data-slot=choice-row]', { hasText: 'Gruppieren nach' }).click()
    await page.getByRole('menuitemradio', { name: by, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await groupBy('Kategorie')
  await expect(part('Ohne Kategorie')).toBeVisible()
  await groupBy('Art')
  for (const title of ['Personen', 'Termine']) await expect(part(title)).toBeVisible()

  // at first each has one line, as tiles all of it opens the same
  const layout = async (as: string) => {
    await options.click()
    await page.getByRole('button', { name: as, exact: true }).click()
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button', { name: `Firma ${family}` }).click()
  await expect(page.locator('[data-role=small]').getByText(`Firma ${family}`).first()).toBeVisible()
  await layout('Kacheln')

  // beside the grid, which stays
  await page.getByRole('button', { name: `Feier ${family}` }).click()
  const panel = page.locator('[data-role=small]')
  await expect(panel.getByText(`Feier ${family}`).first()).toBeVisible()
  await page.getByText(name, { exact: true }).first().click()
  await expect(panel.getByText(name).first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ui')!).state.mainView)).toBe('contacts')
  await expect(part('Personen')).toBeVisible()

  // a part folds
  await part('Organisationen').click()
  await expect(page.getByText(`Firma ${family}`)).toHaveCount(0)
  await expect(part('Termine')).toBeVisible()
})

test('Von sehr vielen Dateien sind nur die zu sehenden da, und das Ende ist erreichbar', async ({ page }) => {
  const name = newName(), text = Buffer.from('Hallo')
  for (let i = 0; i < 90; i++) await newPhoto(`${name} ${i}.`, [7, 51], text, { w: 0, h: 0 }, { dates: [{ id: 'a', value: `19${String(i + 10)}-01-01` }] }, 'text/plain')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } }, filter: { query: '', categories: [], coreOnly: false, showOrgs: false, tokens: [{ k: 'text', id: name }] } } })
  await expect(page.getByText(`${name} 89.`)).toBeVisible()
  await expect(page.getByText(`${name} 0.`)).toHaveCount(0)
  await page.getByText(`${name} 89.`).hover()
  await page.evaluate(() => { const el = [...document.querySelectorAll('div')].find((x) => x.className.includes?.('overflow-y-auto') && x.scrollHeight > x.clientHeight * 2)!; el.scrollTop = el.scrollHeight })
  await expect(page.getByText(`${name} 0.`)).toBeVisible()
})

test('Dateien liegen in Stapeln, Fotos und Texte zusammen, und die Auswahl ändert, wonach', async ({ page }) => {
  const name = randomBytes(8).toString('hex'), text = Buffer.from('Hallo'), d = await device()
  // a year of its own: the events of another run would take the files of the same days
  const year = 1830 + Math.floor(Math.random() * 130)
  const feier = createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: `Feier ${name}` }, { key: 'date', label: 'Beginn', value: `${year}-05-03T18:00` }])
  const fest = createThing(d.doc, 'test', KIND.event, [{ key: 'title', value: `Fest ${name}` }, { key: 'date', label: 'Beginn', value: `${year}-05-02` }, { key: 'date', label: 'Ende', value: `${year}-05-04` }])
  setVal(d.doc, 'test', getThing(d.doc, feier)!, 'partOf', fest)
  await d.close()
  const taken = (value: string) => ({ dates: [{ id: 'd', label: 'Aufgenommen', value: `${year}-05-${value}` }] })
  await newPhoto(`${name} Bild 1`, [7, 50], undefined, undefined, taken('02T10:00'))
  await newPhoto(`${name} Bild 2`, [7, 50], undefined, undefined, taken('03T19:00'))
  // nothing lies on a stack with everything there is
  await newPhoto(`${name} Bild 3`, [7, 50], undefined, undefined, taken('09T10:00'))
  for (const i of [1, 2]) await newPhoto(`${name} Text ${i}`, [7, 50], text, { w: 0, h: 0 }, taken(`03T19:3${i}`), 'text/plain')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { filter: { query: '', categories: [], coreOnly: false, showOrgs: false, tokens: [{ k: 'text', id: name }] } } })
  const pile = (id: string) => page.locator(`[data-pile="${id}"]`), file = (what: string) => page.getByText(`${name} ${what}`)
  await expect(pile(`e.date/event:${fest}`).locator('.map-count')).toHaveText('4')
  await pile(`e.date/event:${fest}`).click()
  await expect(file('Bild 1')).toBeVisible()
  await expect(pile(`e.date/event:${feier}`).locator('.map-count')).toHaveText('3')
  await pile(`e.date/event:${feier}`).click()
  await expect(file('Text 1')).toBeVisible()
  await expect(file('Bild 2')).toBeVisible()
  for (const _ of [1, 2]) await page.getByRole('button', { name: /^Zurück/ }).first().click()
  await page.getByRole('button', { name: /^Darstellung/ }).click()
  await page.getByRole('button', { name: /^Stapeln nach/ }).click()
  await page.getByRole('menuitemradio', { name: 'Art', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(pile('e.type/type:image').locator('.map-count')).toHaveText('3')
  await pile('e.type/type:text').click()
  await expect(file('Bild 1')).toHaveCount(0)
})

test('Die Stapel kommen auch, während ein anderes Gerät eine Datei nach der anderen hochlädt', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on a phone')
  for (let i = 0; i < 2; i++) await newPhoto(newName(), [7, 51], Buffer.from('Hallo'), { w: 0, h: 0 }, {}, 'text/plain')
  let on = true
  const others = (async () => {
    while (on) {
      await newPhoto(newName(), [7, 51], Buffer.from('Hallo'), { w: 0, h: 0 }, {}, 'text/plain')
      await new Promise((r) => setTimeout(r, 200))
    }
  })()
  try {
    await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { piles: 'type' } } } })
    await expect(page.locator('[data-pile="e.type/type:text"]')).toBeVisible()
  } finally {
    on = false
    await others
  }
})

/** A sound file, 8 bit and one second long, as loud as `loud` says from its start (0) to its end (1). */
function wav(loud: (at: number) => number) {
  const rate = 8000, head = Buffer.alloc(44), sound = Buffer.from(Array.from({ length: rate }, (_, i) => 128 + Math.round(120 * loud(i / rate) * Math.sin(i / 3))))
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + rate, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write('data', 36)
  head.writeUInt32LE(rate, 40)
  return Buffer.concat([head, sound])
}

test('Eine Audiodatei zeigt ihren eigenen Ton', async ({ page }) => {
  const name = randomBytes(8).toString('hex')
  await newPhoto(`${name} lauter`, [7, 51], wav((at) => at), { w: 0, h: 0 }, {}, 'audio/wav')
  await newPhoto(`${name} leiser`, [7, 51], wav((at) => 1 - at), { w: 0, h: 0 }, {}, 'audio/wav')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } }, filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: name }] } } })
  const bars = (which: string) => page.getByRole('button', { name: `${name} ${which}` }).locator('rect[rx]').evaluateAll((all) => all.map((bar) => Number(bar.getAttribute('height'))))
  await expect.poll(async () => { const b = await bars('lauter'); return b[0] < b[17] / 4 }, { timeout: 15000 }).toBe(true)
  await expect.poll(async () => { const b = await bars('leiser'); return b[17] < b[0] / 4 }, { timeout: 15000 }).toBe(true)
})

test('Ein Text wird geschrieben und an einer Stelle mit einer Notiz versehen, und beides ist nach dem Neuladen da und wird mit exportiert', async ({ page }, info) => {
  const name = newName()
  await newPhoto(name, [7, 51], Buffer.from('# Einkauf\n\nBrot und Käse'), { w: 0, h: 0 }, {}, 'text/markdown')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } } } })
  await page.getByText(name).first().click()
  const text = page.locator('.cm-content').first()
  await text.getByText('Brot und Käse').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' und Milch')
  // only what is possible right now: the whole line, or the marked words
  const bar = page.getByRole('toolbar', { name: 'Format' })
  await bar.getByRole('button', { name: 'Zitat' }).click()
  // its sign is only to be seen when all are asked for
  await expect(text).not.toContainText('>')
  await page.getByRole('button', { name: 'Alle Zeichen zeigen' }).click()
  await expect(text).toContainText('> Brot und Käse')
  await expect(text).toContainText('# Einkauf')
  await page.getByRole('button', { name: 'Fertig' }).click()
  await expect(bar).toHaveCount(0)
  await expect(text).not.toContainText('#')
  await text.getByText('Brot und Käse').click()
  await page.getByRole('button', { name: 'Alle Zeichen zeigen' }).click()
  await page.keyboard.press('ControlOrMeta+End')
  await bar.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(bar.getByRole('button', { name: 'Fett' })).toHaveCount(0)
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(bar.getByRole('button', { name: 'Fett' })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Notiz hinzufügen' })).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await bar.getByRole('button', { name: 'Notiz hinzufügen' }).click()
  await page.getByRole('textbox', { name: 'Notiz', exact: true }).last().fill('Hafermilch')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(text.getByRole('button', { name: 'Notiz', exact: true })).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(text).toContainText('Brot und Käse und Milch')
  await text.getByRole('button', { name: 'Notiz', exact: true }).click()
  await expect(page.getByText('Hafermilch').last()).toBeVisible()
  if (info.project.name === 'phone') return // there it is the menu of the device
  await page.keyboard.press('Escape')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Laden' }).first().click()])
  expect(await readFile((await file.path())!, 'utf8')).toMatch(/Brot und Käse und Milch%\{c\|[a-z0-9]{6}\|Hafermilch\}/)
})

test('Mit @ wird in einem Text jemand erwähnt, und auf dessen Seite steht der Text', async ({ page }) => {
  const name = newName(), who = `Zora${name.slice(-5)}`
  await newPhoto(name, [7, 52], Buffer.from('Heute war'), { w: 0, h: 0 }, {}, 'text/markdown')
  const { id } = await newPerson(who)
  await openApp(page, id, { files: true, ui: { grids: { files: { stacks: false } } } })
  await page.getByText(name).first().click()
  const text = page.locator('.cm-content').first()
  await text.getByText('Heute war').click()
  await page.keyboard.press('End')
  await page.keyboard.type(` @${who}`)
  await expect(page.locator('[data-slot=popover-content]').getByText(who).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.type('da')
  const chip = text.getByRole('link', { name: who })
  await expect(chip).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(text).toContainText('Heute war')
  await chip.click()
  // the person comes beside or over it, and says where they are mentioned
  await expect(page.getByRole('button', { name: 'Bearbeiten' }).filter({ visible: true })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(name) }).filter({ visible: true }).first()).toBeVisible()
  await page.getByRole('button', { name: /^Zurück zu/ }).click()
  await expect(chip).toBeVisible()
})

test('In einer Tabelle wird eine Zelle geändert', async ({ page }) => {
  const name = newName()
  await newPhoto(name, [7, 51], Buffer.from('Name;Preis\nBrot;3\nMilch;2\n'), { w: 0, h: 0 }, {}, 'text/csv')
  await openApp(page, (await newPerson('Otto')).id, { files: true, ui: { grids: { files: { stacks: false } } } })
  await page.getByText(name).first().click()
  // its tile behind says the same
  await page.locator('[data-document]').getByText('Milch', { exact: true }).last().dblclick()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('Hafer; milch')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Hafer; milch').last()).toBeVisible()
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(page.getByText('Hafer; milch').last()).toBeVisible()
  await expect(page.getByText('Brot', { exact: true }).last()).toBeVisible()
})

test('Eine Notiz an einer Person ist ein Dokument, und beides sagt dasselbe', async ({ page, isMobile }) => {
  const { id } = await newPerson('Mira'), mira = { kind: 'things' as const, ids: [id] }
  // large on the computer; on the phone a page comes up over the view
  await openApp(page, id, isMobile ? { open: mira } : { ui: { page: mira } })
  await page.getByRole('button', { name: 'Bearbeiten' }).last().click()
  await page.getByRole('button', { name: 'Notiz hinzufügen' }).filter({ hasText: 'Notiz', visible: true }).last().click()
  const box = page.getByRole('textbox', { name: 'Notiz', exact: true })
  // nothing is written: there is no note
  await page.getByRole('button', { name: 'Abbrechen' }).filter({ visible: true }).last().click()
  await expect(box).toHaveCount(0)
  await page.getByRole('button', { name: 'Notiz hinzufügen' }).filter({ hasText: 'Notiz', visible: true }).last().click()
  await box.fill('Baut Tele')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  // a click opens the document it is
  await page.locator('[data-note]').getByText('Baut Tele').filter({ visible: true }).first().click()
  const text = page.locator('.cm-content').first()
  await text.click()
  await page.keyboard.press('End')
  await page.keyboard.type('skope')
  await page.waitForTimeout(4000) // the server carries it over
  const d = await device(), notes = propsOf(getThing(d.doc, id), 'note').map(([, p]) => propValue(p))
  await d.close()
  expect(notes).toEqual(['Baut Teleskope'])
  await page.getByRole('button', { name: /^Zurück/ }).filter({ visible: true }).last().click()
  await expect(page.locator('[data-note]').filter({ visible: true }).first()).toContainText('Baut Teleskope')
})

test('Eine Zeitangabe im Rezept öffnet einen Timer, der woanders weiterläuft, klingelt und zurückführt', async ({ page }) => {
  const name = newName(), more = Array.from({ length: 12 }, (_, i) => `${i + 1}. **Schritt ${i + 1}:** Rühren und warten.`).join('\n')
  await newPhoto(name, [7, 51], Buffer.from(`# ${name}\n\n## Zubereitung\n\n${more}\n13. **Kochen:** Dann 20 Minuten köcheln.\n`), { w: 0, h: 0 }, { labels: ['org-category-recipe'] }, 'text/markdown')
  await openApp(page, (await newPerson('Otto')).id, { view: 'recipes' })
  await page.getByText(name).first().click()
  const time = page.getByRole('button', { name: /20 Minuten/ })
  // a tap only opens the window, nothing runs yet
  await time.click()
  const box = page.getByRole('dialog', { name: 'Timer' }), timer = page.getByRole('group', { name: 'Kochen' }).last()
  await expect(box.getByRole('timer')).toHaveText('20:00')
  await box.getByRole('button', { name: '1 Minute mehr' }).click()
  await box.getByRole('button', { name: 'Starten' }).click()
  await expect(box.getByRole('timer')).toHaveText(/^20:5\d$/)
  await box.getByRole('button', { name: 'Stoppen' }).click()
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  // the small button in front of it starts right away
  await timer.getByRole('button', { name: 'Timer starten' }).click()
  await page.getByRole('button', { name: 'Zurück zu Rezepte' }).click()
  await expect(time).toHaveCount(0)
  await expect(timer.getByRole('timer')).toHaveText(/^(20:00|19:5\d)$/)
  await timer.getByRole('button', { name: 'Pause' }).click()
  await timer.getByRole('button', { name: 'Weiter' }).click()
  // it goes on while the app is closed, and nearly all of it is over when it comes back
  await page.evaluate(() => localStorage.setItem('timers', JSON.stringify(JSON.parse(localStorage.getItem('timers')!).map((t: object) => ({ ...t, ends: Date.now() + 4000 })))))
  await page.reload()
  const over = page.getByRole('alertdialog')
  await expect(over).toBeVisible({ timeout: 10_000 })
  await over.getByRole('button', { name: 'Schritt 13 Kochen' }).click()
  await expect(over).toHaveCount(0)
  await expect(time).toBeInViewport()
  await expect(timer.getByRole('timer')).toHaveCount(0)
})

test('Was am Ende einer sehr langen Datei steht, findet die Suche und zeigt es', async ({ page }) => {
  const word = `zwergplanet${Date.now()}`, name = newName()
  const text = JSON.stringify([...Array.from({ length: 30_000 }, (_, i) => ({ nummer: i, objekt: `Stern ${i}`, sichtbar: true })), { objekt: word }], null, 2)
  expect(text.length).toBeGreaterThan(2_000_000)
  await newPhoto(name, [7, 51], Buffer.from(text), { w: 0, h: 0 }, {}, 'application/json')
  await openApp(page, (await newPerson('Otto')).id, { files: true })
  await page.locator('[data-search-field]').filter({ visible: true }).click()
  await page.keyboard.type(word)
  const tile = page.locator('[data-tile], button, a').filter({ hasText: name }).filter({ visible: true }).first()
  await expect(tile).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('Escape')
  await tile.click()
  await expect(page.locator('[data-doc-text] .text-hit')).toHaveText(word)
  await expect(page.locator('[data-doc-text] .text-hit')).toBeInViewport()
})
