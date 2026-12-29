import type { Page } from '@playwright/test'
import type { Accounts } from '@/model/account'
import { getThing, propsOf, propValue } from '@/model/ops'
import { expect, newPerson, openApp, test } from './app'
import { device } from './server'

/* Own accounts (src/components/Accounts.tsx, src/server/accounts.ts). The rules are in tests/model/accounts.test.ts. */

const openAccounts = async (page: Page) => {
  await page.getByTitle(/Einstellungen$/).first().click()
  await page.getByRole('menuitem', { name: 'Server', exact: true }).click()
  await page.getByRole('button', { name: 'Konten' }).click()
}

test('Wer noch kein Konto hat, legt es an, bevor etwas anderes geht', async ({ page }) => {
  // all tests share a server that has accounts already: what it says of them is made up here
  const mira = await newPerson('Mira'), sent: object[] = [], list: Accounts = { admin: false, first: false, todo: 'claim', accounts: [] }
  await page.route('**/api/accounts', (route) => route.fulfill({ json: list }))
  await page.route('**/api/accounts/claim', (route) => {
    sent.push(route.request().postDataJSON() as object)
    return route.fulfill({ json: { ...list, own: mira.id, todo: undefined } })
  })
  await openApp(page, mira.id)
  await expect(page.getByText(`Wähle dein eigenes, ${mira.name}`)).toBeVisible()
  await expect(page.getByTitle(/Einstellungen$/)).toHaveCount(0)
  await page.getByLabel('E-Mail').fill('mira@example.org')
  await page.getByLabel('Neues Passwort').fill('kurz')
  await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await expect(page.getByRole('alert')).toContainText('mindestens 10')
  await page.getByLabel('Neues Passwort').fill('ein langes Passwort')
  await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await expect(page.getByTitle(/Einstellungen$/).first()).toBeVisible()
  expect(sent).toEqual([{ person: mira.id, name: mira.name, mail: 'mira@example.org', password: 'ein langes Passwort' }])
})

test('Einladen, annehmen, wieder entfernen', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const mira = await newPerson('Mira'), ben = await newPerson('Ben'), mail = `${ben.id}@example.org`
  await openApp(page, mira.id)
  await page.waitForFunction(() => 'contacts' in globalThis)
  await openAccounts(page)
  await expect(page.getByText('Super-Admin')).toBeVisible()

  await page.getByRole('button', { name: 'Konto hinzufügen' }).click()
  await page.getByPlaceholder('Suchen').last().fill(ben.name)
  await page.getByRole('button', { name: ben.name }).last().click()
  const link = await page.getByText(/#einladung=/).innerText()

  const context = await browser.newContext(), his = await context.newPage()
  await his.goto(link)
  await expect(his.getByText(`Hallo ${ben.name}`)).toBeVisible()
  await his.getByLabel('E-Mail').fill(mail)
  await his.getByLabel('Neues Passwort').fill('noch ein langes Passwort')
  await his.getByRole('button', { name: 'Konto anlegen' }).click()
  // in at once, as himself: nobody asks who he is
  await his.waitForFunction(() => 'contacts' in globalThis)
  expect(await his.evaluate(() => [localStorage.getItem('userId'), location.hash])).toEqual([ben.id, ''])
  // the address he signs in with is on his card, too
  await expect
    .poll(async () => {
      const d = await device(), t = getThing(d.doc, ben.id)
      const mails = propsOf(t, 'email').map(([, p]) => propValue(p))
      await d.close()
      return mails
    }, { timeout: 20_000 })
    .toEqual([mail])

  // the link is good once
  const again = await browser.newContext(), late = await again.newPage()
  await late.goto(link)
  await expect(late.getByText('Dieser Link gilt nicht mehr')).toBeVisible()
  // but the password is good anywhere
  await late.getByRole('button', { name: 'Zur Anmeldung' }).click()
  await late.getByLabel('E-Mail').fill(mail)
  await late.getByLabel('Passwort').fill('noch ein langes Passwort')
  await late.getByRole('button', { name: 'Los' }).click()
  await late.waitForFunction(() => 'contacts' in globalThis)
  await again.close()

  await page.reload()
  await page.waitForFunction(() => 'contacts' in globalThis)
  await openAccounts(page)
  await expect(page.getByText(mail)).toBeVisible()
  await page.getByRole('button', { name: `Konto von ${ben.name} entfernen` }).click()
  await page.getByRole('button', { name: 'Entfernen', exact: true }).click()
  await expect(page.getByText(mail)).toHaveCount(0)
  // he is signed out at once
  await expect(his.getByText('Nicht mehr angemeldet')).toBeVisible({ timeout: 20_000 })
  await context.close()
})
