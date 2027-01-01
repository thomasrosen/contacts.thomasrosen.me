import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appcast, publicKey } from '../scripts/appcast.ts'

/*
 * Lets an old app replace itself with the one in dist-app, as Sparkle does it for somebody at their Mac:
 * its window comes, the button is clicked, the app ends, the new one opens. The key is made up for this.
 * Only on GitHub's Macs: it puts the app into /Applications and clicks for itself.
 */

if (process.platform !== 'darwin' || !process.env.CI) throw new Error('Only on a Mac of GitHub')
const app = '/Applications/Contacts.app', work = mkdtempSync(join(tmpdir(), 'sparkle-test-')), fresh = join(work, 'new/Contacts.app'), zip = join(work, 'Contacts.zip'), home = join(work, 'home'), seed = randomBytes(32).toString('base64')
if (existsSync(app)) throw new Error(`${app} is there already`)
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const plist = (of, name) => run('plutil', '-extract', name, 'raw', `${of}/Contents/Info.plist`)
const pids = () => spawnSync('pgrep', ['-x', 'Contacts'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
let failed = false
const check = (what, ok, more = '') => {
  console.log(ok ? '✓' : '✗', what, more)
  if (!ok) failed = true
  return ok
}
async function until(what, f, ms = 60_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await f()
    if (last === true) return check(what, true)
    await wait(1000)
  }
  picture(`sparkle-fehler-${what.replace(/\W+/g, '-')}`)
  return check(what, false, JSON.stringify(last))
}
const picture = (name) => spawnSync('screencapture', ['-x', `dist-app/${name}.png`])
/** The names of everything that can be clicked in the windows of the app. */
const ui = (script) => {
  const r = spawnSync('osascript', ['-e', `tell application "System Events" to tell process "Contacts"\n${script}\nend tell`], { encoding: 'utf8', timeout: 20_000 })
  return (r.stdout + r.stderr).trim()
}
const buttons = () => ui('get name of every button of every window')
const click = (...names) => () => {
  const there = buttons(), name = names.find((n) => there.includes(n))
  if (!name) return there
  const said = ui(`repeat with w in windows\nif exists button "${name}" of w then\nclick button "${name}" of w\nreturn "clicked"\nend if\nend repeat`)
  return said.includes('clicked') || said
}

// two apps from the one that was built: an old one, and the new one that is offered
const made = (to, version) => {
  mkdirSync(join(to, '..'), { recursive: true })
  run('ditto', 'dist-app/Contacts.app', to)
  run('plutil', '-replace', 'SUPublicEDKey', '-string', publicKey(seed), `${to}/Contents/Info.plist`)
  if (version) for (const name of ['CFBundleVersion', 'CFBundleShortVersionString']) run('plutil', '-replace', name, '-string', version, `${to}/Contents/Info.plist`)
  run('codesign', '--force', '--deep', '--sign', '-', to)
}
made(fresh)
made(app, '1.0.0')
run('ditto', '-c', '-k', '--keepParent', fresh, zip)
// as if it had been loaded with a browser and allowed in the settings of the system
run('xattr', '-w', 'com.apple.quarantine', '01c1;00000000;Safari;', app)
const version = plist(fresh, 'CFBundleVersion'), text = { 'de-DE': 'Das ist neu.', 'en-GB': 'This is new.' }

// the website: a page that does what this test asks for, the list and the new app
let todo = '', opened = 0, state
const port = 4760, site = `http://localhost:${port}`
const say = (type, body) => [200, { 'content-type': type }, body]
writeFileSync(join(work, 'appcast.xml'), appcast({ zip: readFileSync(zip), url: `${site}/Contacts.zip`, seed, release: { version, summary: text, changes: [{ area: 'general', text }] } }))
createServer((req, res) => {
  const at = req.url.split('?')[0]
  if (at === '/Contacts.zip') return res.writeHead(200, { 'content-length': statSync(zip).size }), void createReadStream(zip).pipe(res)
  if (at === '/state') {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => ((state = JSON.parse(body)), res.end(todo), (todo = '')))
    return
  }
  if (at === '/') opened++
  const [code, head, body] = at === '/appcast.xml' ? say('application/xml', readFileSync(join(work, 'appcast.xml'))) : at === '/' ? say('text/html', `<title>Contacts</title><body style="font:20px system-ui;padding:60px">Contacts<script>setInterval(async () => { const what = await (await fetch('/state', { method: 'POST', body: JSON.stringify(await contactsDesktop.state()) })).text(); if (what) contactsDesktop.do(what) }, 500)</script>`) : [404, {}, '']
  res.writeHead(code, head).end(body)
}).listen(port)

// for every app that is opened from now on, also the one Sparkle opens
const given = { CONTACTS_HOME: home, CONTACTS_APP: site }
for (const [k, v] of Object.entries(given)) run('launchctl', 'setenv', k, v)
try {
  run('open', app)
  await until('the old app runs', () => !!state || 'no page')
  check('it can replace itself', state?.takesApp === true)
  const old = pids()
  if (!(await until('Sparkle comes by itself', () => buttons().includes('Install') || buttons()))) {
    todo = 'take-app'
    await until('Sparkle comes when it is asked for', () => buttons().includes('Install') || buttons())
  }
  picture('sparkle-1')
  await until('clicked: install', click('Install Update', 'Install'))
  await wait(1500)
  picture('sparkle-2')
  await until('clicked: open the new one', () => (plist(app, 'CFBundleVersion') === version ? true : click('Install and Relaunch', 'Install & Relaunch')()), 120_000)
  picture('sparkle-3')
  const before = opened
  await until('the new app is in its place', () => plist(app, 'CFBundleVersion') === version || plist(app, 'CFBundleVersion'), 120_000)
  await until('the new app runs', () => (opened > before && pids().length > 0 && !pids().some((p) => old.includes(p))) || JSON.stringify({ opened, before, old, now: pids() }), 90_000)
  await wait(6000)
  picture('sparkle-4')
  const windows = ui('get name of every window')
  check('nothing is asked after that', !/update/i.test(windows), windows)
  run('codesign', '--verify', '--deep', '--strict', app)
  check('the new app is whole', true)
} finally {
  for (const k of Object.keys(given)) run('launchctl', 'unsetenv', k)
  spawnSync('pkill', ['-x', 'Contacts'])
  if (failed) console.log(spawnSync('log', ['show', '--last', '6m', '--style', 'compact', '--predicate', 'process == "Contacts" AND (eventMessage CONTAINS "parkle" OR subsystem CONTAINS "parkle") OR process == "Autoupdate" OR process == "Updater" OR (process == "tccd" AND eventMessage CONTAINS "contacts")'], { encoding: 'utf8', maxBuffer: 1e9 }).stdout.slice(-30_000))
}
process.exit(failed ? 1 : 0)
