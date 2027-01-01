import { EMPTY_FILTER } from '@/model/filter'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { expect, newName, newPerson, openApp, test } from './app'
import { device } from './server'

/* A press beside an open menu only closes it (src/lib/curtain.tsx), also where something lies over the page. */

test('Ein Klick neben ein Menü schließt es nur, was dahinter liegt, merkt nichts davon', async ({ page, isMobile }) => {
  const me = await newPerson('Mira'), { id, name } = await newPerson('Anna')
  await openApp(page, me.id, { view: 'contacts', ui: { filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: name }] } } })
  const row = page.locator(`[data-picks=view] [data-pick="${id}"]`), opened = page.getByRole('heading', { name })
  const field = page.locator('[data-search-field]').filter({ visible: true })
  await expect(row).toBeVisible({ timeout: 20_000 })
  /** As a person does it: at a point, whatever lies there. */
  const press = async (on: typeof row, button: 'left' | 'right' = 'left') => {
    const b = (await on.boundingBox())!, x = b.x + 24, y = b.y + b.height / 2
    await (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y, { button }))
  }
  // the only row is moved down to where no menu reaches
  await row.evaluate((el) => (el.style.translate = `0 ${innerHeight - 180 - el.getBoundingClientRect().top}px`))

  const menus = [
    { open: page.getByRole('button', { name: /^Anzeigen/ }).first(), shown: page.locator('[data-slot=popover-content]') },
    { open: page.getByRole('button', { name: 'Hinzufügen' }).first(), shown: page.locator('[data-slot=menu-content]') },
  ]
  for (const { open, shown } of menus) {
    for (const at of [row, field, open]) {
      await open.click()
      await expect(shown).toBeVisible()
      await press(at)
      await expect(shown).toHaveCount(0)
      await page.waitForTimeout(300)
      await expect(shown).toHaveCount(0)
      await expect(opened).toHaveCount(0)
      await expect(field).not.toBeFocused()
    }
    if (isMobile) continue
    await open.click()
    await expect(shown).toBeVisible()
    await press(row, 'right')
    await expect(page.locator('[data-slot=popover-content],[data-slot=menu-content]')).toHaveCount(0)
  }

  // and then everything works again
  await press(row)
  await expect(opened.first()).toBeVisible()
})

test('Eine Liste unter einem Feld: Im Feld lässt sich weiter tippen, daneben schließt sie nur', async ({ page, isMobile }) => {
  const d = await device()
  const id = createThing(d.doc, 'test', KIND.org, [{ key: 'name', value: newName() }])
  await d.close()
  await openApp(page, id, { view: 'contacts', open: { kind: 'things', ids: [id] } })
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).filter({ visible: true }).first().click()
  const field = page.getByRole('combobox', { name: 'Rechtsform' }), list = page.locator('[data-slot=combobox-content]')
  await field.scrollIntoViewIfNeeded()
  await field.click()
  await expect(list).toBeVisible()
  await field.click()
  await field.pressSequentially('verein')
  await expect(list).toBeVisible()
  await expect(field).toHaveValue('verein')
  // the search lies over everything, and still gets nothing of it
  const b = (await page.locator('[data-search-field]').filter({ visible: true }).boundingBox())!
  await (isMobile ? page.touchscreen.tap(b.x + 24, b.y + b.height / 2) : page.mouse.click(b.x + 24, b.y + b.height / 2))
  await expect(list).toHaveCount(0)
  await expect(page.locator('[data-search-field]:focus')).toHaveCount(0)
})
