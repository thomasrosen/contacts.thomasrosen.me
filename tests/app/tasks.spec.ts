import { getThing } from '@/model/ops'
import { createOrgCategory } from '@/model/places'
import { createTask, labelsOfTask, liveTasks } from '@/model/tasks'
import { expect, newName, newPerson, openApp, test } from './app'
import { device } from './server'

test('Einen Task in eine andere Spalte ziehen und abhaken', async ({ page }, { project }) => {
  test.skip(project.name === 'phone', 'dragging is for the mouse')
  const me = await newPerson('Mira'), mark = newName(), buy = `Besorgen ${mark}`, call = `Anrufen ${mark}`
  const d = await device()
  const [from, to] = [buy, call].map((label) => createOrgCategory(d.doc, me.id, label, '', ['task']))
  for (const title of ['Mehl kaufen', 'Eier kaufen']) createTask(d.doc, me.id, { title: `${title} ${mark}`, labels: [from] })
  await d.close()

  await openApp(page, me.id, { view: 'tasks', ui: { taskLayout: 'board' } })
  const column = (id: string) => page.locator(`[data-column="${id}"]`)
  const card = (id: string, title: string) => column(id).locator('[draggable]', { hasText: `${title} ${mark}` })
  await expect(card(from, 'Eier kaufen')).toBeVisible()

  await card(from, 'Mehl kaufen').dragTo(column(to))
  await expect(card(to, 'Mehl kaufen')).toBeVisible()
  await expect(card(from, 'Mehl kaufen')).toHaveCount(0)

  // ticked off it stays for a moment, then it goes
  await card(to, 'Mehl kaufen').getByRole('checkbox').click()
  await expect(card(to, 'Mehl kaufen').getByRole('checkbox')).toBeChecked()
  await expect(card(to, 'Mehl kaufen')).toHaveCount(0)

  const after = await device()
  await expect.poll(() => liveTasks(after.doc).filter((x) => x.title.endsWith(mark)).map((x) => [x.title.split(' ')[0], !!x.done, labelsOfTask(after.doc, getThing(after.doc, x.id)!).map((c) => c.id)]).sort()).toEqual([['Eier', false, [from]], ['Mehl', true, [to]]])
  await after.close()
})
