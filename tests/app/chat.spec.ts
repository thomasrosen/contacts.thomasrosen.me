import type { Page } from '@playwright/test'
import { liveThings, linksBetween, getThing, propsOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { sourcesOf } from '@/model/sources'
import { expect, libraryThere, newName, newPerson, openApp, test } from './app'
import { device } from './server'

// a microphone that beeps every second
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

type Block = { type: 'text'; text: string } | { type: 'tool_use'; name: string; input: unknown }
type Asked = { messages: { role: string; content: { type: string; text?: string; content?: unknown; is_error?: boolean }[] }[] }
/** Answers in place of Claude, in the form its API has; gives what it was asked. */
async function playClaude(page: Page, answers: ((asked: Asked) => Block[])[]) {
  const asked: Asked[] = []
  await page.route('**/api/ai/chat', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ready: true } })
    const body = route.request().postDataJSON() as Asked, blocks = answers[asked.length](body)
    asked.push(body)
    const tools = blocks.some((b) => b.type === 'tool_use')
    const events: object[] = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } }]
    blocks.forEach((b, index) => {
      if (b.type === 'text') events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } })
      else events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `t${asked.length}-${index}`, name: b.name, input: {} } }, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } })
      events.push({ type: 'content_block_stop', index })
    })
    events.push({ type: 'message_delta', delta: { stop_reason: tools ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } }, { type: 'message_stop' })
    await route.fulfill({ contentType: 'text/event-stream', body: events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('') })
  })
  return asked
}
const results = (a: Asked) => a.messages.at(-1)!.content

test('Gesprochenes wird erst als Übersicht gezeigt und nach dem Ja mit allen Quellen eingetragen', async ({ page }) => {
  const family = newName(), me = await newPerson('Laura', family)
  await page.route('**/api/ai/audio*', (route) => route.fulfill({ json: { by: 'test', language: 'de', parts: [{ text: `Nele ${family} singt mit mir im Stadtchor.`, start: 0, end: 2 }] } }))
  const nele = { fields: [{ key: 'givenName', value: 'Nele' }, { key: 'familyName', value: family }] }
  const asked = await playClaude(page, [
    () => [{ type: 'tool_use', name: 'search', input: { query: `Nele ${family}` } }],
    // too early: nobody has seen anything yet
    () => [{ type: 'tool_use', name: 'create_person', input: nele }],
    () => [{ type: 'tool_use', name: 'show_plan', input: { text: 'Nele ist neu.', items: [{ name: `Nele ${family}`, kind: 'person', details: ['Kennt dich'] }, { name: me.name, kind: 'person', id: me.id, details: [] }] } }],
    () => [{ type: 'tool_use', name: 'batch', input: { steps: [{ tool: 'create_person', as: 'nele', input: nele }, { tool: 'connect', input: { a: '$nele', b: me.id, category: 'knows' } }] } }],
    () => [{ type: 'text', text: 'Nele ist da.' }],
  ])
  const ready = page.waitForResponse('**/api/ai/chat')
  await openApp(page, me.id)
  await ready
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).first().click()
  await page.getByRole('menuitem').first().click()
  const window = page.getByRole('dialog', { name: 'Automatisch per Chat' })
  await window.getByRole('button', { name: 'Sprechen' }).click()
  await expect(window.getByText(`Nele ${family} singt mit mir im Stadtchor.`)).toBeVisible({ timeout: 15_000 })
  await window.getByRole('button', { name: 'Aufnahme beenden' }).click()
  await expect(window.getByRole('textbox')).toContainText(`Nele ${family}`)
  expect(asked).toHaveLength(0)
  await window.getByRole('button', { name: 'Senden' }).click()

  await expect(window.getByText('Nele ist neu.')).toBeVisible()
  expect(results(asked[2])[0]).toMatchObject({ is_error: true, content: expect.stringContaining('has not seen a plan') })
  await window.getByRole('button', { name: 'Eintragen' }).click()
  await expect(window.getByText('Nele ist da.')).toBeVisible()
  await expect(window.getByRole('button', { name: `Nele ${family}` })).toBeVisible()

  // with everybody: the entries, and where they are from
  await expect.poll(async () => (await libraryThere()).filter((m) => m.createdBy === me.id).length).toBe(3)
  const files = (await libraryThere()).filter((m) => m.createdBy === me.id).map((m) => m.id).sort()
  await expect(async () => {
    const d = await device()
    try {
      const [id, t] = liveThings(d.doc, KIND.person).find(([, t]) => propsOf(t, 'familyName').some(([, p]) => p.get('value') === family) && propsOf(t, 'givenName').some(([, p]) => p.get('value') === 'Nele'))!
      const link = linksBetween(d.doc, id, me.id)[0]
      for (const y of [propsOf(t, 'givenName')[0][1], getThing(d.doc, link.id)!]) expect(sourcesOf(y).map((s) => s.media).sort()).toEqual(files)
    } finally {
      await d.close()
    }
  }).toPass()
})
