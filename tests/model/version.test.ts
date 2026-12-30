import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, vi } from 'vitest'
import { parse } from 'yaml'
import { LOCALES } from '@/i18n'
import { AREAS, byArea, newerThan, newsFor, type Release } from '@/model/changelog'
import { reach } from '@/archive/reach'
import type { Access } from '@/model/session'
import { isTemporary } from '@/model/transfer'
import { compare, order, refusal, SAYS, SAYS_IN_URL, VERSION } from '@/version'
import { Door, serve, type Place } from '@/server/http'

const all = parse(readFileSync('changelog.yaml', 'utf8')) as Release[]

test('Der Changelog: jede Version einmal, die neueste oben ist die der App', () => {
  // a new version: at the top of changelog.yaml and in src/version.ts (CLAUDE.md, "Versionen")
  expect(all[0].version).toBe(VERSION)
  expect(all.map((r) => r.version).filter((v) => !/^\d+\.\d+\.\d+$/.test(v))).toEqual([])
  for (const [i, r] of all.slice(1).entries()) expect(order(all[i].version, r.version), `${all[i].version} > ${r.version}`).toBeGreaterThan(0)
})

test('Der Changelog: alles in allen Sprachen, kurz und mit bekannter Ansicht', () => {
  for (const { version, summary, breaking, changes, ...rest } of all) {
    expect(Object.keys(rest), version).toEqual([])
    for (const text of [summary, ...(breaking ? [breaking] : []), ...changes.map((c) => c.text)]) expect(Object.keys(text).sort(), version).toEqual([...LOCALES].sort())
    for (const text of Object.values(summary)) expect(text.split(/[.!?](?:\s|$)/).filter(Boolean).length, text).toBeLessThanOrEqual(2)
    for (const { area } of changes) expect(AREAS).toContain(area)
    expect(changes.length, version).toBeGreaterThan(0)
    // what breaks is said, and only a new first number may break something
    expect(!!breaking, version).toBe(/^[2-9]\d*\.0\.0$|^1\d+\.0\.0$/.test(version))
  }
})

test('Sicherheit steht oben, gezeigt wird nur, was neuer ist', () => {
  const r: Release = { version: '1.10.0', summary: {}, changes: [{ area: 'general', text: { a: '1' } }, { area: 'map', text: { a: '2' } }, { area: 'security', text: { a: '3' } }, { area: 'map', text: { a: '4' } }] }
  expect(byArea(r).map((g) => [g.area, g.texts.length])).toEqual([['security', 1], ['map', 2], ['general', 1]])
  expect(newerThan([r, { ...r, version: '1.9.0' }, { ...r, version: '1.2.3' }], '1.9.0').map((x) => x.version)).toEqual(['1.10.0'])
})

test('Ist der Server älter als die App, steht von dem, was sie schon hat, nur da, was nicht zu ihren Ansichten gehört', () => {
  const release = (version: string, ...areas: Release['changes'][number]['area'][]): Release => ({ version, summary: {}, changes: areas.map((area) => ({ area, text: {} })) })
  const all = [release('1.4.0', 'map', 'server'), release('1.3.0', 'map', 'server'), release('1.2.0', 'map'), release('1.1.0', 'server')]
  const news = (server?: string) => newsFor(all, server, '1.3.0').map((r) => [r.version, ...r.changes.map((c) => c.area)])
  expect(news()).toEqual([['1.4.0', 'map', 'server']])
  expect(news('1.1.0')).toEqual([['1.4.0', 'map', 'server'], ['1.3.0', 'server']])
})

test('Es passt, was dieselbe erste Zahl hat; wer nichts sagt, ist von vor 1.0.0', () => {
  expect([compare('1.9.3', '1.0.0'), compare('2.0.0', '1.9.0'), compare('1.9.0', '2.0.0'), compare('10.0.0', '9.0.0')]).toEqual(['fits', 'newer', 'older', 'newer'])
  const from = (headers: Record<string, string>, query = '') => refusal(new Request(`https://x/api/check${query}`, { headers }), '2.1.0')?.status
  expect([from({}), from({ 'x-contacts-version': '1.4.0' }), from({ 'x-contacts-version': '3.0.0' }), from({ 'x-contacts-version': '2.0.0' }), from({}, '?v=2.0.0'), from({}, '?v=1.0.0')]).toEqual([426, 426, 426, undefined, undefined, 426])
  expect([refusal(new Request('https://x/', { headers: SAYS })), refusal(new Request(`https://x/?${SAYS_IN_URL}`))]).toEqual([undefined, undefined])
  // what still has to be sent stays until both fit again
  expect(isTemporary({ status: 426 } as never)).toBe(true)
})

test('Ein Server sagt seine Version jedem und lässt mit einer anderen nichts durch, auch nicht die Anmeldung', async () => {
  const toBook = vi.fn(async (_: Request) => new Response(null, { status: 204 })), place = { door: new Door(), toBook, later: () => {}, ai: {} } as unknown as Place
  const other = { 'x-contacts-version': '99.0.0' }
  for (const [path, method] of [['/api/session', 'POST'], ['/api/session/renew', 'POST'], ['/api/check', 'GET'], ['/parties/address-book/x', 'GET'], ['/parties/address-book/x/media/1', 'POST']]) {
    const res = await serve(new Request(`https://x${path}`, { method, headers: other }), place)
    expect([path, res.status, await res.json()]).toEqual([path, 426, { version: VERSION }])
  }
  expect(toBook).not.toHaveBeenCalled()
  // these have no version of the app
  for (const path of ['/api/who', '/dav/', '/mcp']) await serve(new Request(`https://x${path}`, { headers: other }), place)
  expect(toBook).toHaveBeenCalledTimes(3)
})

test('Vor dem Verbinden wird nach der Version gefragt: mit einer anderen keine Verbindung, mit einer passenden schon', async () => {
  let version: string | undefined, upgrades = 0
  const server = createServer((_, res) => void res.end(JSON.stringify({ id: 'x', version }))).on('upgrade', (_, socket) => (upgrades++, socket.destroy()))
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  const to = reach(`http://localhost:${(server.address() as AddressInfo).port}/parties/address-book/main`, { token: async () => 't' } as unknown as Access)
  const heard = () => new Promise<string | undefined>((done) => {
    let said: string | undefined
    to.open({ version: (v) => (said = v), open: () => {}, message: () => {}, close: () => done(said) })
  })
  try {
    version = '99.0.0'
    expect([await heard(), upgrades]).toEqual(['99.0.0', 0])
    version = VERSION
    expect([await heard(), upgrades]).toEqual([VERSION, 1])
    // a server from before there were versions counts as 1.0.0: with another first number than this one, so no connection either
    version = undefined
    expect([await heard(), upgrades]).toEqual(['1.0.0', 1])
  } finally {
    server.close()
  }
})
