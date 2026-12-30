import { expect, newPerson, openApp, test } from './app'
import { account } from './server'

test.setTimeout(15_000)
test('Mit KI verbinden: der neue Schlüssel gilt sofort und lässt sich abschalten', async ({ page, request }, info) => {
  const { id, name } = await newPerson('Anna'), mail = `${name.split(' ')[1].toLowerCase()}@example.org`
  // a key belongs to an account: Anna has one, and is in the first area
  await account(id, name, mail)
  await openApp(page, id, { mail })
  const menu = async (...items: string[]) => {
    await page.getByTitle(/Einstellungen$/).first().click()
    for (const x of items) await page.getByRole('menuitem', { name: x }).click()
  }
  const shot = (n: string) => process.env.SHOTS && page.waitForTimeout(500).then(() => page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${n}.png` }))
  await menu('Mit KI verbinden')
  await shot('1')
  await page.getByRole('textbox', { name: 'Titel' }).fill(`Claude ${name}`)
  await page.getByRole('button', { name: 'Schlüssel erstellen' }).click()
  const secret = (await page.getByText(/^contacts_/).textContent())!
  await shot('2')
  const ask = () => request.post('/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get', arguments: { id } } }, headers: { authorization: `Bearer ${secret}` } })
  await expect(async () => expect((await ask()).status()).toBe(200)).toPass({ timeout: 10_000 })
  expect(await (await ask()).text()).toContain(name.split(' ')[1])

  await page.keyboard.press('Escape')
  await menu('Entwickler-Tools', 'API-Schlüssel')
  await shot('3')
  await page.getByRole('button', { name: `Claude ${name}` }).click()
  await shot('4')
  await page.getByRole('button', { name: 'Abschalten' }).click()
  await page.getByRole('button', { name: 'Abschalten' }).last().click()
  await expect(page.getByRole('button', { name: `Claude ${name}` })).toContainText('Abgeschaltet')
  await expect(async () => expect((await ask()).status()).toBe(401)).toPass({ timeout: 10_000 })
})
