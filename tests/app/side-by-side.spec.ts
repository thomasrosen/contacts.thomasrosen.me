import { expect, newFamily, openApp, test } from './app'

// one big, one small: what the green and the red dot do with them
test('Groß und klein tauschen die Plätze', async ({ page }, info) => {
  test.skip(info.project.name !== 'computer', 'am Handy gibt es nur eine Ansicht')
  const { id } = await newFamily()
  await openApp(page, id, { view: 'graph', open: { kind: 'things', ids: [id] } })
  const frame = (name: string) => page.locator(`[data-frame^="${name}|"]:not([data-copy])`)
  const person = frame('page'), graph = frame('view')
  await expect(person).toHaveAttribute('data-role', 'small')
  await expect(person).toHaveAttribute('data-side', 'right')

  await person.getByRole('button', { name: 'Vollbild' }).click()
  await expect(person).toHaveAttribute('data-role', 'big')
  await expect(graph).toHaveAttribute('data-side', 'left')
  // nothing of the movement is left behind
  await expect(page.locator('[data-copy]')).toHaveCount(0)
  await expect.poll(async () => (await person.boundingBox())!.width).toBe(page.viewportSize()!.width)

  await page.getByRole('button', { name: 'Zurück' }).first().click()
  await expect(person).toHaveAttribute('data-side', 'right')
  await expect(graph).toHaveAttribute('data-role', 'big')

  await page.keyboard.press('Escape')
  await expect(person).toHaveCount(0)
})
