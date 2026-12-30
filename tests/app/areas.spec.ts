import type { Page } from '@playwright/test'
import { areasIn } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { expect, newName, newPerson, openApp, test } from './app'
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
