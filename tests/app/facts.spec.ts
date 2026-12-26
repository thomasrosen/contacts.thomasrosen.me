import { KIND } from '@/model/schema'
import { createFact } from '@/model/facts'
import { createThing } from '@/model/ops'
import { expect, newName, newPerson, openApp, test } from './app'
import { device } from './server'

test('Beim Fakt sagen, wer gemeint ist, und Wörter markieren und verknüpfen', async ({ page }) => {
  const me = await newPerson('Mira'), jonas = await newPerson('Jonas'), vera = await newPerson('Vera')
  await openApp(page, me.id, { view: 'facts' })
  const input = page.getByRole('textbox', { name: 'Fakt oder Frage, @ für Namen' })
  const mark = newName()
  await input.fill(`Seine Eltern essen gern Spargel ${mark}`)
  await input.press('Enter')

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
  await openApp(page, me.id, { view: 'facts' })
  const row = page.locator('p', { hasText: mark })
  const lines = (el: HTMLElement | SVGElement) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return [...range.getClientRects()].filter((r) => r.width > 1).map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right)].join())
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
