import type { Locator, Page } from '@playwright/test'
import * as Y from 'yjs'
import { areasIn, changeArea, createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { EMPTY_FILTER } from '@/model/filter'
import { addLink, addProp, addThingToArea, areasOf, areasOfEntry, displayName, getThing, liveEntry, liveThings, propsOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { expect, libraryThere, newName, newPerson, newPhoto, openApp, test } from './app'
import { account, device, tokenOf } from './server'

/* Areas (src/components/Areas.tsx). The rules are in tests/model/areas*.test.ts, what the server lets through in server.spec.ts and mcp.spec.ts. */

const openAreas = async (page: Page) => {
  await page.getByTitle(/Einstellungen$/).first().click()
  await page.getByRole('menuitem', { name: 'Bereiche', exact: true }).click()
}

test('Einen Bereich anlegen und jemanden hineinlassen, der ihn dann bei sich sieht', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), mail = `${ben.id.toLowerCase()}@example.org`, name = `Chor ${newName()}`
  // Ben has an account, but is in no area yet
  await account(ben.id, ben.name, mail, null)

  await openApp(page, mira.id)
  await page.waitForFunction(() => 'contacts' in globalThis)
  await openAreas(page)
  await page.getByRole('button', { name: 'Bereich hinzufügen' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  await page.getByRole('button', { name: 'Bereich anlegen' }).click()
  // who makes it moderates it
  await expect(page.getByRole('button', { name: `Rolle von ${mira.name}` })).toHaveText(/Moderieren/)
  await page.getByRole('button', { name: 'Person hinzufügen' }).click()
  await page.getByPlaceholder('Suchen').last().fill(ben.name)
  await page.getByRole('button', { name: ben.name }).last().click()
  await expect(page.getByRole('button', { name: `Rolle von ${ben.name}` })).toHaveText(/Lesen/)
  await page.getByRole('button', { name: `Rolle von ${ben.name}` }).click()
  await page.getByRole('menuitemradio', { name: 'Bearbeiten' }).click()
  await expect(page.getByRole('button', { name: `Rolle von ${ben.name}` })).toHaveText(/Bearbeiten/)
  // what each role can stands where roles are given
  await expect(page.getByText('Nimmt nur heraus, was selbst eingetragen wurde.')).toBeVisible()

  // the server gives it to Ben, and to nobody who is not in it
  await expect
    .poll(async () => {
      const d = await device(await tokenOf(mail))
      viewAs(d.doc, { user: ben.id })
      const mine = areasIn(d.doc).filter((a) => a.name === name).map((a) => `${a.right} ${a.members.length}`)
      await d.close()
      return mine
    }, { timeout: 20_000 })
    .toEqual(['write 2'])

  // Ben's own app: the new area, and one of his own, which he got because he moderates none
  const his = await (await browser.newContext({ locale: 'de-DE' })).newPage()
  await openApp(his, ben.id, { mail })
  await his.waitForFunction(() => 'contacts' in globalThis)
  await openAreas(his)
  await expect(his.getByRole('button', { name: new RegExp(`${name}.*Bearbeiten · 2 Personen`) })).toBeVisible()
  await expect(his.getByRole('button', { name: /Mein Bereich.*Moderieren · 1 Person/ })).toBeVisible()
  // he can look at it, but not change who is in it
  await his.getByRole('button', { name: new RegExp(name) }).click()
  await expect(his.getByText('Deine Rolle: Bearbeiten')).toBeVisible()
  await expect(his.getByRole('button', { name: 'Person hinzufügen' })).toHaveCount(0)
})

test('Einen Eintrag in einen weiteren Bereich legen: Wer nur dort ist, sieht ihn dann, und sonst nichts', async ({ page }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), mail = `${ben.id.toLowerCase()}@example.org`, name = `Chor ${newName()}`, tel = '+49 30 23125001'
  await account(ben.id, ben.name, mail, null)
  // an area with Ben in it, and a number of Mira that so far only the first area has
  const d = await device()
  // without a name of its own it is called after whoever moderates it, which other tests change
  changeArea(d.doc, MAIN, { name: 'Adressbuch' })
  const choir = createArea(d.doc, mira.id, { name })
  setMember(d.doc, choir, ben.id, 'read')
  addProp(d.doc, mira.id, getThing(d.doc, mira.id)!, 'tel', { value: tel })
  addProp(d.doc, mira.id, getThing(d.doc, mira.id)!, 'email', { value: 'mira@example.org' })
  await d.close()
  const seenByBen = async () => {
    const his = await device(await tokenOf(mail))
    viewAs(his.doc, { user: ben.id })
    const t = getThing(his.doc, mira.id), all = t ? ['tel', 'email', 'givenName'].flatMap((k) => propsOf(t, k).map(([, p]) => String(p.get('value')))) : []
    await his.close()
    return all
  }
  expect(await seenByBen()).toEqual([])

  await openApp(page, mira.id, { open: { kind: 'things', ids: [mira.id] } })
  await page.waitForFunction(() => 'contacts' in globalThis)
  // every entry says where it is
  const signs = page.getByRole('button', { name: 'Bereiche: Adressbuch', exact: true })
  await expect(signs.first()).toBeVisible()
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).first().click()
  await page.getByRole('textbox', { name: 'Telefon' }).locator('xpath=following::button[starts-with(@aria-label, "Bereiche:")][1]').click()
  // it always stays in one area
  await expect(page.getByRole('menuitemcheckbox', { name: 'Adressbuch' })).toBeDisabled()
  await page.getByRole('menuitemcheckbox', { name }).click()
  await page.keyboard.press('Escape')
  const both = page.getByRole('button', { name: `Bereiche: Adressbuch · ${name}`, exact: true })
  await expect(both.last()).toBeVisible()

  // Ben gets the number, and neither her name nor her e-mail address
  await expect.poll(seenByBen, { timeout: 20_000 }).toEqual([tel])

  // and out again
  await both.last().click()
  await page.getByRole('menuitemcheckbox', { name }).click()
  await expect.poll(seenByBen, { timeout: 20_000 }).toEqual([])
})

test('Im Graphen durch Ziehen auswählen und das Ausgewählte in einen neuen Bereich legen', async ({ page }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), name = `Fest ${newName()}`
  // only she is in the graph: with everybody other tests made, somebody else could stand in the rectangle
  await openApp(page, mira.id, { view: 'graph', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: mira.name.split(' ')[1] }] } } })
  await page.waitForFunction(() => 'contacts' in globalThis)
  const box = (await page.locator('canvas').first().boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  // a small rectangle around oneself, once the graph is laid out: whoever is in it is chosen
  await expect(async () => {
    await page.keyboard.press('Escape')
    await page.getByTitle('Mich finden').click()
    await page.waitForTimeout(600)
    await page.mouse.move(x - 45, y - 45)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 4 })
    await page.mouse.move(x + 45, y + 45, { steps: 4 })
    await expect(page.locator('[data-slot=choosing]')).toBeVisible()
    await page.mouse.up()
    await expect(page.getByRole('button', { name: '1 ausgewählt' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 40_000 })
  await expect(page.locator('[data-slot=choosing]')).toBeHidden()
  // the menu comes only with a click on how much it is
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: '1 ausgewählt' }).click()
  await page.getByRole('menuitem', { name: 'Bereiche', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Neuer Bereich' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  // for a moment after a menu closed, taps do nothing (PersonActions.tsx)
  await expect(async () => {
    await page.getByRole('button', { name: 'Bereich anlegen' }).click({ timeout: 1000 })
    await expect(page.getByRole('button', { name: `Rolle von ${mira.name}` })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  // on the server: she is in the new area with her name, and still in the first one
  await expect
    .poll(async () => {
      const d = await device()
      const area = areasIn(d.doc).find((a) => a.name === name)?.id, t = getThing(d.doc, mira.id)!
      const there = area ? [areasOf(t).includes(area), areasOf(t).includes(MAIN), propsOf(t, 'givenName').length] : []
      await d.close()
      return there
    }, { timeout: 20_000 })
    .toEqual([true, true, 1])
})

test('Zwei Verbundene in einen Bereich legen: Die Verbindung kommt mit, außer man wählt sie ab', async ({ page, isMobile }) => {
  test.skip(isMobile)
  test.setTimeout(60_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), names = [`Chor ${newName()}`, `Fest ${newName()}`]
  const d = await device(), [choir, party] = names.map((name) => createArea(d.doc, mira.id, { name })), link = addLink(d.doc, mira.id, mira.id, ben.id, 'knows')
  await d.close()
  // the newest first, so that both are in sight however many other tests made
  await openApp(page, mira.id, { open: { kind: 'things', ids: [mira.id] }, ui: { grids: { contacts: { sort: { by: 'created', desc: true } } } } })
  const row = (name: string) => page.locator('[data-picks=view]').getByText(name).last()
  for (const { name } of [mira, ben]) await row(name).click({ modifiers: ['Control'] })
  await row(ben.name).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bereiche', exact: true }).click()
  const tick = page.getByRole('menuitemcheckbox', { name: /Verbindungen mitnehmen/ })
  await expect(tick).toBeChecked()
  // the menu stays open: with it into one area, without it into the other
  await page.getByRole('menuitemcheckbox', { name: names[0] }).click()
  await tick.click()
  await expect(tick).not.toBeChecked()
  await page.getByRole('menuitemcheckbox', { name: names[1] }).click()
  await expect
    .poll(async () => {
      const there = await device(), at = [ben.id, link].map((id) => ((areas) => [areas.includes(choir), areas.includes(party)])(areasOf(getThing(there.doc, id)!)))
      await there.close()
      return at
    }, { timeout: 20_000 })
    .toEqual([[true, true], [true, false]])
})

test('Die Bereiche von mehreren: an- und abwählen, erst nach einem Moment oder beim Schließen gilt es, und die Hilfe steht darüber', async ({ page, isMobile }) => {
  test.skip(isMobile)
  test.setTimeout(60_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), names = [`Chor ${newName()}`, `Fest ${newName()}`]
  const d = await device(), [choir, party] = names.map((name) => createArea(d.doc, mira.id, { name })), link = addLink(d.doc, mira.id, mira.id, ben.id, 'knows')
  for (const id of [mira.id, ben.id, link]) addThingToArea(d.doc, mira.id, getThing(d.doc, id)!, choir)
  addThingToArea(d.doc, mira.id, getThing(d.doc, ben.id)!, party)
  await d.close()
  const there = async () => {
    const d = await device(), at = [mira.id, ben.id, link].map((id) => [choir, party].map((a) => Number(areasOf(getThing(d.doc, id)!).includes(a))).join(''))
    await d.close()
    return at.join(' ')
  }
  // the newest first, so that both are in sight however many other tests made
  await openApp(page, mira.id, { open: { kind: 'things', ids: [mira.id] }, ui: { grids: { contacts: { sort: { by: 'created', desc: true } } } } })
  const row = (name: string) => page.locator('[data-picks=view]').getByText(name).last()
  for (const { name } of [mira, ben]) await row(name).click({ modifiers: ['Control'] })
  await row(ben.name).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bereiche', exact: true }).click()
  const [all, some] = names.map((name) => page.getByRole('menuitemcheckbox', { name })), is = (row: Locator, to: string) => expect(row).toHaveAttribute('aria-checked', to)
  await is(all, 'true')
  await is(some, 'mixed')
  // a third click leaves it as it was, and nobody ever got anything of the clicks before
  for (const to of ['true', 'false', 'mixed']) {
    await some.click()
    await is(some, to)
  }
  await page.waitForTimeout(1500)
  expect(await there()).toBe('10 11 10')
  // the help over the menu, which is still there when it is closed
  const help = page.getByRole('dialog', { name: 'Einträge in Bereichen' }), shut = help.getByRole('button', { name: 'Schließen' })
  const openHelp = async () => {
    await page.getByRole('menuitem', { name: 'Hilfe' }).last().click()
    // only then a key goes there, and not to the menu: nobody is as fast as a test
    await expect(shut).toBeFocused()
  }
  await openHelp()
  await shut.click()
  await expect(help).toBeHidden()
  await is(some, 'mixed')
  // beside it closes only the help as well
  await openHelp()
  await page.mouse.click(5, 5)
  await expect(help).toBeHidden()
  await is(some, 'mixed')
  await openHelp()
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
  await is(some, 'mixed')
  // the first one after a moment, the second one as soon as the menu closes
  await all.click()
  await is(all, 'false')
  await expect.poll(there, { timeout: 20_000 }).toBe('00 01 00')
  await some.click()
  await is(some, 'true')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
  await expect(some).toBeHidden()
  await expect.poll(there, { timeout: 20_000 }).toBe('01 01 01')
})

test('Im Suchfeld nur einen Bereich zeigen: gewählt oder getippt', async ({ page, isMobile }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), name = `Chor ${newName()}`
  const d = await device()
  addThingToArea(d.doc, mira.id, getThing(d.doc, mira.id)!, createArea(d.doc, mira.id, { name }))
  await d.close()
  await openApp(page, mira.id, { view: 'contacts' })
  // the list only draws who is in sight, so it is counted: other tests left many more
  // on the phone there is no number: there the own card stands at the top only while nothing is filtered
  const field = page.getByPlaceholder('Suchen').last(), count = page.getByRole('heading', { name: /^\d+ Eintr/ }).first(), card = page.getByText('Meine Karte').filter({ visible: true })
  const all = () => (isMobile ? expect(card).toBeVisible() : expect(count).toHaveText(/^([2-9]|\d\d+) Einträge$/))
  const one = () => (isMobile ? expect(card).toHaveCount(0) : expect(count).toHaveText(/^1 Eintrag$/))
  await all()
  await field.click()
  await page.locator('[data-find]', { hasText: 'Bereiche' }).click()
  // in a dropdown, the window stays as it is
  await expect(page.getByRole('heading', { name: 'Filter', exact: true })).toBeVisible()
  await page.getByRole('menuitem', { name }).click()
  await expect(page.getByRole('button', { name: `im Bereich ${name} entfernen` })).toBeVisible()
  await page.keyboard.press('Escape')
  await one()
  await expect(page.getByText(ben.name)).toHaveCount(0)
  await expect(page.getByText(mira.name).first()).toBeVisible()
  // without it everybody is back, and the same as a sentence
  await page.getByRole('button', { name: `im Bereich ${name} entfernen` }).click()
  await all()
  await field.fill(`im Bereich ${name}`)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `im Bereich ${name} entfernen` })).toBeVisible()
  await page.keyboard.press('Escape')
  await one()
})

test('In zwei Bereichen zugleich arbeiten: Neues steht in beiden, und vor dem ersten Eintrag lässt sich das noch ändern', async ({ page, isMobile }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), name = `Chor ${newName()}`, given = `Neu${newName()}`
  const d = await device()
  setMember(d.doc, MAIN, mira.id, 'moderate')
  changeArea(d.doc, MAIN, { name: 'Adressbuch' })
  const choir = createArea(d.doc, mira.id, { name })
  await d.close()
  await openApp(page, mira.id, { view: 'contacts' })
  const plus = page.getByRole('button', { name: 'Hinzufügen', exact: true }).first()
  await plus.click()
  await page.getByRole('menuitem', { name: /Neues kommt in/ }).click()
  await page.getByRole('menuitemcheckbox', { name }).click()
  await expect(page.getByRole('menuitemcheckbox', { name })).toBeChecked()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await plus.click()
  await page.getByRole('menuitem', { name: 'Person', exact: true }).click()
  // nothing is entered yet: the sign says where it will go, and that can be changed
  const sign = page.getByRole('button', { name: `Bereiche: Adressbuch · ${name}` }).last()
  await sign.click()
  await page.getByRole('menuitemcheckbox', { name: 'Adressbuch' }).click()
  await page.keyboard.press('Escape')
  await page.getByPlaceholder('Vorname').fill(given)
  await page.getByPlaceholder('Vorname').blur()
  await expect(page.getByRole('button', { name: `Bereiche: ${name}` }).first()).toBeVisible()
  await expect.poll(async () => {
    const now = await device(), made = liveThings(now.doc, KIND.person).find(([, t]) => displayName(t) === given)
    const areas = made ? areasOf(made[1]) : undefined
    await now.close()
    return areas
  }).toEqual([choir])
  // the next one is in both (on the phone the first one lies over the list)
  if (isMobile) {
    await page.getByRole('button', { name: 'Fertig', exact: true }).click()
    await page.getByRole('button', { name: /^Zurück/ }).filter({ visible: true }).first().click()
  }
  await plus.click()
  await page.getByRole('menuitem', { name: 'Person', exact: true }).click()
  await page.getByPlaceholder('Vorname').fill(`${given}zwei`)
  await page.getByPlaceholder('Vorname').blur()
  await expect(page.getByRole('button', { name: `Bereiche: Adressbuch · ${name}` }).first()).toBeVisible()
})

test('Einen Bereich löschen: Alles daraus liegt danach im anderen, auch das Foto und was offline noch dazukam', async ({ page }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), mail = `${ben.id.toLowerCase()}@example.org`, old = `Chor ${newName()}`, next = `Fest ${newName()}`
  await account(ben.id, ben.name, mail, null)
  const d = await device()
  setMember(d.doc, MAIN, mira.id, 'moderate')
  const from = createArea(d.doc, mira.id, { name: old }), to = createArea(d.doc, mira.id, { name: next })
  setMember(d.doc, from, ben.id, 'write')
  const tel = intoArea(d.doc, from, () => addProp(d.doc, mira.id, getThing(d.doc, mira.id)!, 'tel', { value: '+49 30 23125001' }))
  await d.close()
  const photo = await newPhoto(`Probe ${newName()}`, [13.4, 52.5], undefined, undefined, { areas: [from] })
  // Ben has the area and is offline from now on
  const his = await device(await tokenOf(mail)), offline = new Y.Doc()
  Y.applyUpdate(offline, Y.encodeStateAsUpdate(his.doc))
  await his.close()
  viewAs(offline, { user: ben.id })

  await openApp(page, mira.id)
  await page.waitForFunction(() => 'contacts' in globalThis)
  await openAreas(page)
  await page.getByRole('button', { name: new RegExp(old) }).click()
  await page.getByRole('button', { name: /^Bereich löschen/ }).click()
  await page.getByRole('radio', { name: new RegExp(next) }).click()
  await expect(page.getByText(/Kontakte, Orte, Termine und anderes: 1, Fotos und Dateien: 1/)).toBeVisible()
  await expect(page.getByText(`Danach sehen es nur noch in ihren anderen Bereichen: ${ben.name}`)).toBeVisible()
  await page.getByRole('button', { name: 'Bereich löschen', exact: true }).last().click()
  await expect(page.getByRole('status').filter({ hasText: 'ist gelöscht' })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(next) })).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(old) })).toHaveCount(0)

  addProp(offline, ben.id, getThing(offline, mira.id)!, 'email', { value: 'mira@example.org' })
  const back = await device(await tokenOf(mail))
  Y.applyUpdate(back.doc, Y.encodeStateAsUpdate(offline, Y.encodeStateVector(back.doc)))
  await back.close()
  await expect
    .poll(async () => {
      const s = await device(), t = getThing(s.doc, mira.id)!, of = (key: string) => propsOf(t, key).map(([x, p]) => [String(p.get('value')), areasOfEntry(t, x).join()])
      const all = [...of('tel'), ...of('email'), [liveEntry(t, tel) !== undefined, areasIn(s.doc).some((a) => a.id === from)]]
      await s.close()
      return all
    }, { timeout: 30_000 })
    .toEqual([['+49 30 23125001', to], ['mira@example.org', to], [true, false]])
  await expect.poll(async () => (await libraryThere()).find((m) => m.id === photo)?.props.areas, { timeout: 20_000 }).toEqual([to])
})

test('Im Graphen auf den Namen eines Bereichs tippen: Das öffnet seine Einstellungen', async ({ page }) => {
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), mail = `${mira.id.toLowerCase()}@example.org`
  await account(mira.id, mira.name, mail, 'read')
  const d = await device(await tokenOf(mail))
  viewAs(d.doc, { user: mira.id })
  // one without a name of its own, with somebody in it
  const id = createArea(d.doc, mira.id, { color: '#dc2626' })
  setMember(d.doc, id, ben.id, 'write')
  addThingToArea(d.doc, mira.id, getThing(d.doc, mira.id)!, id)
  await d.close()

  // only this one has a frame then, in the middle of the picture
  await page.addInitScript((off) => localStorage.setItem('graphView', JSON.stringify({ cats: {}, v: 2, areasOff: [off] })), MAIN)
  await openApp(page, mira.id, { view: 'graph', mail })
  const canvas = page.locator('canvas').first(), box = (await canvas.boundingBox())!, about = canvas.locator('xpath=..')
  // the pointer on the name says who is in it
  let who: string | null = ''
  await expect(async () => {
    for (let y = box.y + 70; y < box.y + box.height - 80; y += 8) {
      await page.mouse.move(box.x + box.width / 2, y)
      who = await about.getAttribute('title')
      if (who) return page.mouse.down().then(() => page.mouse.up())
    }
    throw new Error('No name there')
  }).toPass({ timeout: 20_000 })
  expect(who).toBe(`Moderieren: ${mira.name}\nBearbeiten: ${ben.name}`)
  await expect(page.getByRole('button', { name: `Rolle von ${ben.name}` })).toHaveText(/Bearbeiten/)
})
