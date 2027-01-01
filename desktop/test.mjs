import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { _electron, chromium } from '@playwright/test'
import { tokenFor } from '../scripts/token.mjs'
import { SAYS } from '../src/version.ts'

/*
 * Tries out the built app: setting it up, the server without a window, an address book that is only on
 * this computer, new versions, also broken ones. On a Mac also previews of what only a Mac reads, and a
 * disk that is ejected and comes back. With a cloud on this computer (`wrangler dev` with the built app,
 * its address in CLOUD, the password to set it up in CLOUD_PASSWORD), never with the real one. On Windows also opening
 * at sign-in and, only on GitHub's computers, the installer.
 */

const mac = process.platform === 'darwin', windows = process.platform === 'win32', root = mkdtempSync(join(tmpdir(), 'archiv-')), home = join(root, 'home'), { CLOUD, CLOUD_PASSWORD } = process.env
if (!/^http:\/\/localhost:\d+$/.test(CLOUD ?? '')) throw new Error('CLOUD: only one on this computer')
const app = 'dist-app/Contacts.app/Contents', exe = mac ? `${app}/MacOS/Contacts` : windows ? resolve('dist-app/Contacts.exe') : 'dist-app/Contacts', inside = mac ? `${app}/Resources` : 'dist-app/resources', server = join(inside, 'app/version/server.mjs')
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const failed = []
let e, page, picture
const check = (what, ok, more = '') => {
  console.log(ok ? '✓' : '✗', what, more)
  if (!ok) failed.push(what)
}
async function until(what, f, ms = 40_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await f()
    if (last === true) return check(what, true)
    await wait(400)
  }
  check(what, false, JSON.stringify(last))
  await page?.screenshot({ path: 'dist-app/fehler.png' }).catch(() => {})
}
const env = { ...process.env, CONTACTS_HOME: home, CONTACTS_APP: CLOUD, CONTACTS_LANG: 'de' }
delete env.CONTACTS_ARCHIVE
delete env.DEBUG // Playwright's, see mac.yml
const args = process.platform === 'linux' ? ['--no-sandbox'] : []
const state = () => (existsSync(join(home, 'archiv.state.json')) ? JSON.parse(readFileSync(join(home, 'archiv.state.json'), 'utf8')) : {})
/** The account there. `CLOUD_PASSWORD` only sets the cloud up. */
const MAIL = 'mira@example.org', WORD = 'ein langes Wort zum Testen'
/** A session of this test at the cloud: the password itself opens nothing else. */
let signedIn
const cloudKey = () => (signedIn ??= signIn())
async function signIn() {
  const first = await tokenFor(CLOUD, CLOUD_PASSWORD, 'Test')
  const res = await fetch(`${CLOUD}/api/accounts/first`, { method: 'POST', headers: { ...SAYS, 'content-type': 'application/json', 'x-access-key': first }, body: JSON.stringify({ person: 'mira', name: 'Mira Sommer', mail: MAIL, password: WORD }) })
  if (!res.ok) throw new Error(`Account: ${res.status}`)
  return tokenFor(CLOUD, WORD, 'Test', MAIL)
}
const library = async () => (await (await fetch(`${CLOUD}/parties/address-book/adressbuch-2/media?since=0`, { headers: { ...SAYS, 'x-access-key': await cloudKey() } })).json()).entries
/** The servers of this test that run, by the version they are from. */
/** On Windows: everything of the app that runs, the app itself and what it started. */
const running = () => run('powershell', '-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='Contacts.exe'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`).split(/\r?\n/).filter(Boolean)
const servers = () => (windows ? running().filter((l) => /server\.mjs"? start/.test(l)) : run('bash', '-c', `ps -axo pid=,command= | grep 'server.mjs start' | grep -v grep || true`).split('\n').filter(Boolean))
/** The newer version the test offers is asked for at every start, over everything else: later. It is taken further below. */
const notNow = (e) => e.context().addInitScript(() => void setInterval(() => [...document.querySelectorAll('button')].find((b) => ['Später', 'Later'].includes(b.textContent.trim()))?.click(), 200))
/** Whatever language this computer has: the test looks for German words. */
const german = async (page) => {
  await page.waitForLoadState()
  await page.evaluate(() => (localStorage.setItem('language', 'de-DE'), location.reload()))
}
/** The address book is empty: somebody made up. */
const iAm = async (page) => {
  const create = page.getByRole('button', { name: /mich anlegen/ }), fields = page.getByRole('textbox')
  await page.getByText('Wer bist du?').waitFor()
  // nobody is there: the form comes by itself
  await create.or(page.getByText('Bild auswählen')).first().waitFor()
  if (await create.isVisible()) await create.click()
  await fields.nth(0).fill('Mira')
  await fields.nth(1).fill('Sommer')
  await page.locator('button[type=submit]').click()
}
/**
 * Opened as somebody does it, without Playwright in between; it only looks at the window afterwards. On
 * Windows a start through Playwright hangs once the app was started by hand before, and that before
 * anything of the app runs.
 */
const openByHand = async (exe) => {
  const port = 9333
  spawn(exe, [...args, `--remote-debugging-port=${port}`], { env, stdio: 'ignore', detached: true }).unref()
  for (let n = 0; n < 60; n++) {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }).catch(() => undefined), page = browser?.contexts()[0]?.pages()[0]
    if (page?.url().startsWith(CLOUD)) return { browser, page }
    await browser?.close()
    await wait(500)
  }
  throw new Error('The app has no window')
}
const open = async () => {
  /*
   * Now and then Playwright gets no answer on GitHub's Macs, although the app runs and shows its window
   * (haengt-1.png): then once more. An app that really does not start fails every time.
   */
  const start = async (n = 1) => {
    // looked at while it hangs, afterwards it is gone
    const look = setTimeout(() => {
      mkdirSync('dist-app', { recursive: true })
      console.log(run('bash', '-c', `screencapture -x dist-app/haengt-${n}.png; cp "$DEBUG_FILE" dist-app/haengt-${n}.txt; ps -axo pid,etime,command | grep -iE 'contacts|SecurityAgent|UserNotif' | grep -v grep | cut -c1-200; true`))
    }, mac ? 40_000 : 2 ** 31 - 1)
    try {
      return await _electron.launch({ executablePath: exe, args, env, timeout: 60_000 })
    } catch (err) {
      if (!mac || n === 3) throw err
      console.log(`Try ${n}:`, err.message.split('\n')[0])
    } finally {
      clearTimeout(look)
    }
    return start(n + 1)
  }
  const e = await start()
  await notNow(e)
  const page = await e.firstWindow()
  page.on('pageerror', (err) => console.log('page:', err.message))
  await german(page)
  return { e, page, picture: (name) => page.screenshot({ path: `dist-app/${name}.png` }) }
}

// ---------------------------------------------------------------- set up, with the cloud
const folder = join(root, 'Fotos')
mkdirSync(join(folder, 'Urlaub'), { recursive: true })
copyFileSync('public/icons/512.png', join(folder, 'Urlaub/Bild.png'))
;({ e, page, picture } = await open())
const save = page.getByRole('button', { name: 'Speichern', exact: true })
await save.waitFor({ timeout: 40_000 })
const menu = await e.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((m) => [m.label, ...m.submenu.items.filter((i) => i.type !== 'separator').map((i) => i.label)]))
check('Jeder Punkt im Menü hat einen Text', menu.length > 3 && menu.flat().every(Boolean), menu.map((m) => m[0]).join(', '))
await e.evaluate(({ dialog }, path) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })), folder)
const pick = page.getByRole('button', { name: 'Ordner auswählen …' })
await pick.click()
await page.getByText('Ordnerstruktur ersetzen?').waitFor()
await wait(500)
await picture('sortieren')
await page.getByRole('button', { name: 'Nein', exact: true }).click()
await page.getByText('Ordnerstruktur ersetzen?').waitFor({ state: 'hidden' })
check('Mit Nein wird der Ordner nicht genommen', (await page.getByText(folder).count()) === 0)
await pick.click()
await page.getByRole('button', { name: 'Ja, ersetzen' }).click()
await picture('einrichten')
await save.click()
await page.getByText('Ohne weiteren Server?').waitFor()
await page.getByRole('button', { name: 'Zurück', exact: true }).click()
await page.getByRole('button', { name: 'Server hinzufügen' }).click()
await cloudKey()
const mail = page.getByLabel('E-Mail', { exact: true }), word = page.getByLabel('Passwort', { exact: true }), connect = page.getByRole('button', { name: 'Speichern und verbinden' })
await mail.fill(MAIL)
await word.fill('falsch')
await connect.click()
await page.getByText('E-Mail-Adresse oder Passwort falsch.').waitFor()
check('Ein falsches Passwort bleibt zum Ändern stehen', (await word.inputValue()) === 'falsch')
await word.fill(WORD)
await connect.click()
await page.locator('[title^="ID "]').first().waitFor()
await wait(1500)
await picture('server')
await save.click()
await until('Server läuft', () => state().state === 'running' || state())
await until('Die Datei ist in der Cloud, mit Vorschau, ohne Original', async () => ((all) => (all.length === 1 && all[0].away && (!mac || all[0].preview === 'ok')) || all)(await library()))
await until('Nach Datum einsortiert', () => (!existsSync(join(folder, 'Urlaub/Bild.png')) && readdirSync(folder, { recursive: true }).some((p) => /^\d{4}[\\/]\d{4}-\d\d[\\/]Bild\.png$/.test(p))) || readdirSync(folder))
// back to the beginning, and the same again
await page.getByRole('button', { name: 'Zurück', exact: true }).click()
await page.getByText('Contacts einrichten').or(page.getByText('Set Up Contacts')).waitFor({ timeout: 40_000 })
await german(page)
check('Zurück zur Einrichtung, der Ordner steht noch da', await page.getByText(folder).waitFor().then(() => true, () => false))
await page.getByRole('button', { name: 'Server hinzufügen' }).click()
await mail.fill(MAIL)
await word.fill(WORD)
await connect.click()
await page.locator('[title^="ID "]').first().waitFor()
await save.click()
await iAm(page)
await until('Das Fenster ist auch beim eigenen Server angemeldet', () => page.evaluate(() => (JSON.parse(localStorage.getItem('servers') ?? '[]').some((s) => s.signedIn && s.kind === 'archive') ? true : localStorage.getItem('servers'))))
check('Kein Passwort in den Einstellungen', !readFileSync(join(home, 'archiv.yaml'), 'utf8').includes(WORD))
const settings = () => e.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label.startsWith('Einstellungen')).click())
/** The window of the servers, and one of them. */
const row = (name) => page.getByRole('dialog', { name: 'Server' }).getByRole('button', { name })
await settings()
await row(/Dieser Computer/).waitFor()
await wait(1500)
await picture('einstellungen')
await row(/Dieser Computer/).click()
await page.getByRole('dialog').getByText('Dieser Server ist').waitFor()
await picture('dieser-computer')
await until('Der eigene Server sagt, wie viel er belegt und wie viel frei ist', () => page.getByText(/ von .* belegt · .* frei/).count().then((n) => n === 1 || n))
await page.keyboard.press('Escape')

// ---------------------------------------------------------------- without a window
await e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
await wait(1500)
check('Ohne Fenster läuft der Server weiter', servers().length === 1 && (await e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 0, servers().join())
const again = e.waitForEvent('window')
await e.evaluate(({ app }) => void app.emit('activate'))
await until('Das Fenster geht wieder auf', () => e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1))
page = await again
await page.waitForLoadState()
if (mac) {
  // no bar in another colour: the page goes up under the buttons of the window, and is told how high their row is
  const row = () => page.evaluate(() => parseFloat(getComputedStyle(document.body, '::before').height) || 0), full = (on) => e.evaluate(({ BrowserWindow }, on) => BrowserWindow.getAllWindows()[0].setFullScreen(on), on)
  await until('Die Seite reicht bis unter die Knöpfe des Fensters', async () => ((h) => (h > 20 && h < 60) || h)(await row()))
  run('screencapture', '-x', 'dist-app/fenster.png')
  await full(true)
  await until('Im Vollbild ist dort kein Platz frei', async () => ((h) => h === 0 || h)(await row()))
  await full(false)
  await until('Danach wieder', async () => ((h) => h > 20 || h)(await row()))
}

// ---------------------------------------------------------------- only on this computer
const before = JSON.stringify(await library())
await settings()
await row(/^(Verbunden|Nicht verbunden)? ?Cloud/).click()
await row('Cloud trennen').click()
await page.getByRole('button', { name: 'Wechseln', exact: true }).click()
await until('Läuft ohne Cloud', () => (state().state === 'running' && state().database === 'local') || state())
await until('Von selbst angemeldet', () => page.evaluate(() => JSON.parse(localStorage.getItem('server') ?? '{}').kind === 'archive').catch(() => false))
await page.getByText('Mira Sommer').first().waitFor({ timeout: 20_000 })
check('Die Kontakte sind noch da', true)
copyFileSync('public/icons/192.png', join(folder, 'nur hier.png'))
await wait(4000)
check('In der Cloud ist alles wie vorher', JSON.stringify(await library()) === before)
await page.screenshot({ path: 'dist-app/nur-hier.png' })
check('Das Fenster nimmt das eigene Zertifikat an', await page.evaluate(() => fetch('https://localhost:4748/api/who').then((r) => r.ok, () => false)))
// iPhones, calendars and AI programs ask here now; the window began anew
await german(page)
await iAm(page)
await page.locator('button[title*="Einstellungen"]').first().click()
await page.getByRole('menuitem', { name: 'Exportieren' }).click()
await page.getByRole('menuitem', { name: 'Kontakte abonnieren' }).click()
await until('Kontakte-Abo kommt vom eigenen Server', () => page.getByRole('dialog').getByText('Geht nur auf diesem Computer').isVisible())
await wait(500)
await page.screenshot({ path: 'dist-app/abo.png' })
await page.keyboard.press('Escape')
check('Kalender-Abo antwortet', (await fetch('http://localhost:4748/caldav/principal/', { method: 'PROPFIND' })).status === 401)

// ---------------------------------------------------------------- and with the cloud again
await settings()
await page.getByRole('button', { name: 'Server hinzufügen' }).click()
await page.getByLabel('E-Mail', { exact: true }).fill(MAIL)
await page.getByLabel('Passwort', { exact: true }).fill(WORD)
await page.getByRole('button', { name: 'Speichern und verbinden' }).click()
await page.getByRole('heading', { name: /^Mit .* synchronisieren$/ }).waitFor()
await page.screenshot({ path: 'dist-app/synchronisieren.png' })
await page.getByRole('button', { name: 'Synchronisieren starten' }).click()
await until('Holt wieder von der Cloud', () => (state().state === 'running' && state().database === 'local' && state().servers?.length === 1) || state().lines)
await until('Die Liste sagt, dass drüben noch jemand zustimmen muss', () => page.getByText('Wartet dort auf Bestätigung').first().isVisible())
await page.screenshot({ path: 'dist-app/wartet.png' })
check('Bis dahin kommt nichts in die Cloud', (await library()).length === 1)
{
  const at = `${CLOUD}/parties/address-book/adressbuch-2/media/allowed`, headers = { ...SAYS, 'x-access-key': await cloudKey(), 'content-type': 'application/json' }
  const [asked] = (await (await fetch(at, { headers })).json()).filter((a) => a.ok === undefined)
  check('Jemand sagt dort Ja', (await fetch(at, { method: 'POST', headers, body: JSON.stringify({ id: asked?.id, ok: true }) })).ok, JSON.stringify(asked))
}
await until('Was nur hier war, ist auch in der Cloud, und was dort war, ist noch da', async () => ((all) => (['Bild.png', 'nur hier.png'].every((n) => all.some((m) => m.name === n)) && all.length === 2) || all.map((m) => m.name))(await library()))
await until('Die Liste sagt nicht mehr, dass etwas wartet', () => page.getByText('Wartet dort auf Bestätigung').count().then((n) => n === 0 || n))
await page.keyboard.press('Escape')
await page.locator('button[title*="Einstellungen"]').first().click()
await page.getByRole('menuitem', { name: 'Synchron', exact: true }).click()
await until('„Synchron“ sagt, dass alles da ist', () => page.getByText('Alle 2 Originale sind hier').first().isVisible().then((all) => all || page.getByRole('dialog').innerText()))
await page.screenshot({ path: 'dist-app/synchron.png' })
await page.keyboard.press('Escape')
await settings()
// by its name or, where it has none, by its address
await row(/^(Verbunden|Nicht verbunden)? ?(Cloud|localhost:)/).click()
await page.getByRole('button', { name: /trennen$/ }).last().click()
await page.getByRole('heading', { name: /^Nicht mehr mit/ }).waitFor()
await page.screenshot({ path: 'dist-app/trennen.png' })
await page.getByRole('button', { name: 'Nicht mehr synchronisieren' }).click()
await until('Getrennt', () => (state().state === 'running' && state().servers?.length === 0) || state().servers)
check('In der Cloud bleibt alles', (await library()).length === 2)

// ---------------------------------------------------------------- new versions
const asked = await page.evaluate(() => globalThis.contactsDesktop.state())
if (asked.update.phase === 'ready') {
  check('Nichts wird geladen, bevor jemand es sagt', !readdirSync(join(home, 'Versionen')).some((d) => /^\d+/.test(d)))
  await page.evaluate(() => void globalThis.contactsDesktop.do('take-update')).catch(() => {})
  await until('Neue Version läuft, sobald jemand sie nimmt', () => servers().some((s) => s.includes(join(home, 'Versionen'))) || servers())
} else check('Neue Version gefunden', false, JSON.stringify(asked.update))
/** What was started by the app itself, not by Playwright. */
async function quit() {
  const from = Date.now()
  // Windows has no way to ask a program from outside: the app is asked as its installer does it
  if (windows) execFileSync(exe, [...args, '--quit'], { env, stdio: 'ignore' })
  else
    for (const s of servers()) {
      const parent = run('ps', '-o', 'ppid=', '-p', s.trim().split(' ')[0]).trim()
      process.kill(Number(parent), 'SIGTERM')
    }
  // on Windows the app itself has to be gone, too: as long as it is there, a second one ends at once
  await until('Nach dem Beenden läuft nichts weiter', () => (windows ? running() : servers()).length === 0 || (windows ? running() : servers()), 15_000)
  console.log(' ', Date.now() - from, 'ms')
}
await quit()
// one that does not even start
const loaded = readdirSync(join(home, 'Versionen')).filter((d) => /^\d+$/.test(d)).at(-1), broken = join(home, 'Versionen', String(Number(loaded) + 5))
mkdirSync(broken)
const about = JSON.parse(readFileSync(join(home, 'Versionen', loaded, 'latest.json'), 'utf8'))
for (const f of Object.keys(about.files)) {
  const data = f === 'app.cjs' ? 'throw new Error("broken")' : readFileSync(join(home, 'Versionen', loaded, f))
  writeFileSync(join(broken, f), data)
  about.files[f].sha256 = createHash('sha256').update(data).digest('hex')
}
writeFileSync(join(broken, 'latest.json'), JSON.stringify({ ...about, built: about.built + 5 }))
spawn(exe, args, { env, stdio: 'ignore', detached: true }).unref()
await until('Eine kaputte Version wird aufgegeben, die davor läuft', () => servers().some((s) => s.includes(loaded)) || servers())
await quit()

// ---------------------------------------------------------------- only on a Mac
if (mac) {
  const src = 'public/icons/512.png', heic = join(root, 'Bild.heic'), pdf = join(root, 'Blatt.pdf')
  run('sips', '-z', '1800', '2400', src, '--out', join(root, 'gross.png'))
  run('sips', '-s', 'format', 'heic', join(root, 'gross.png'), '--out', heic)
  run('sips', '-s', 'format', 'pdf', src, '--out', pdf)
  const film = run('bash', '-c', 'find /System/Library /Library -name "*.mov" -size +50k 2>/dev/null | head -1 || true').trim()
  const maker = spawn(join(inside, 'helper'), ['--pictures'], { stdio: ['pipe', 'pipe', 'inherit'] }), answers = new Map()
  createInterface({ input: maker.stdout }).on('line', (l) => ((a) => answers.set(a.n, a))(JSON.parse(l)))
  const files = [heic, pdf, ...(film ? [film] : [])]
  files.forEach((path, n) => maker.stdin.write(`${JSON.stringify({ n, path, out: Object.fromEntries([64, 400, 1600].map((px) => [px, join(root, `${n}-${px}`)])) })}\n`))
  await until('Vorschauen fertig', () => answers.size === files.length || [...answers])
  files.forEach((path, n) => {
    const made = existsSync(join(root, `${n}-1600`)) && run('sips', '-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'format', join(root, `${n}-1600`)).split('\n').slice(1).join(' ')
    check(`Vorschau von ${path.split('/').at(-1)}`, !!answers.get(n)?.w && /jpeg/.test(made || ''), `${JSON.stringify(answers.get(n))} ${made}`)
  })
  check('HEIC so groß wie das Original', answers.get(0)?.w === 2400 && answers.get(0)?.h === 1800)
  maker.stdin.end()

  // GitHub's Macs have no Apple Intelligence: there it only has to say so. Where it is on, it has to answer
  const model = (ask) => JSON.parse(execFileSync(join(inside, 'helper'), ['--model'], { input: JSON.stringify(ask), encoding: 'utf8' }))
  const { state: has } = model({})
  check('Sagt, ob Apples Modell da ist', ['ready', 'off', 'none'].includes(has), has)
  if (has === 'ready') {
    const said = model({ system: 'Antworte nur mit dem Ort.', prompt: 'Anna wohnt in Leipzig.' })
    check('Apples Modell liest einen Satz', /Leipzig/.test(said.text), JSON.stringify(said))
  }

  const image = join(root, 'platte.dmg'), disk = '/Volumes/Archivtest', on = join(disk, 'Fotos')
  run('hdiutil', 'create', '-size', '300m', '-fs', 'APFS', '-volname', 'Archivtest', image)
  const attach = () => run('hdiutil', 'attach', image, '-nobrowse')
  attach()
  mkdirSync(join(on, 'Urlaub/Tag 1'), { recursive: true })
  copyFileSync(heic, join(on, 'Urlaub/Tag 1/Bild.heic'))
  copyFileSync(pdf, join(on, 'Blatt.pdf'))
  const node = { ...env, ELECTRON_RUN_AS_NODE: '1', CONTACTS_ARCHIVE: join(home, 'archiv.yaml') }
  execFileSync(exe, [server, 'set', '--folder', on, '--sort', 'true', '--database', 'cloud', '--cloud', CLOUD, '--cloud-mail', MAIL, '--cloud-password', WORD], { env: node, stdio: ['ignore', 'inherit', 'inherit'] })
  spawn(exe, ['--quiet'], { env, stdio: 'ignore', detached: true }).unref()
  await until('Läuft von der Platte', () => (state().state === 'running' && state().folder === on) || state())
  await until('Alle Dateien in der Cloud, mit Vorschau, ohne Original', async () => ((all) => (all.map((m) => m.name).sort().join() === 'Bild.heic,Bild.png,Blatt.pdf,nur hier.png' && all.every((m) => m.away && m.preview === 'ok')) || all.map((m) => [m.name, m.preview, m.away]))(await library()))
  check('Mit HTTPS und eigenem Zertifikat', /"id"/.test(run('bash', '-c', `curl -s --cacert '${join(home, 'archiv.cert.pem')}' https://localhost:4748/api/who || true`)))
  const ids = async () => (await library()).map((m) => m.id).sort().join()
  const known = await ids(), from = Date.now()
  console.log('  Auswerfen ab', new Date(from).toISOString())
  let out = ''
  try {
    out = run('diskutil', 'unmount', disk)
  } catch (err) {
    out = String(err.stderr ?? err)
  }
  check('Lässt sich auswerfen', !existsSync(on), `${Date.now() - from} ms ${out.trim()}`)
  console.log(readFileSync(join(homedir(), 'Library/Logs/Contacts Archiv.log'), 'utf8').split('\n').filter((l) => / goes, /.test(l)).join('\n'))
  await until('Sagt, dass der Ordner fehlt', () => state().state === 'no-folder' || state().state, 15_000)
  if (existsSync(disk)) run('diskutil', 'unmount', 'force', disk)
  attach()
  for (const d of readdirSync(on).filter((d) => /^\d{4}$/.test(d))) renameSync(join(on, d), join(on, `Ferien ${d}`))
  await until('Läuft wieder, sobald die Platte da ist', () => state().state === 'running' || state().state, 20_000)
  await wait(8000)
  check('Verschobene Dateien bleiben dieselben', (await ids()) === known)
  await quit()
}

// ---------------------------------------------------------------- only on Windows
if (windows) {
  const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', atLogin = () => run('reg', 'query', RUN).split(/\r?\n/).filter((l) => l.toLowerCase().includes(exe.toLowerCase()))
  /** The page may load once more just now: then it is asked again. */
  const set = async (atLogin) => {
    for (let n = 0; ; n++) {
      try {
        await page.waitForFunction(() => !!globalThis.contactsDesktop)
        return await page.evaluate((atLogin) => globalThis.contactsDesktop.setApp({ atLogin }).then(() => globalThis.contactsDesktop.state()).then((s) => s.settings.atLogin), atLogin)
      } catch (err) {
        if (n > 3) throw err
        await wait(1000)
      }
    }
  }
  const byHand = await openByHand(exe)
  page = byHand.page
  await until('Nach dem Beenden geht die App wieder auf, mit den Kontakten', () => page.getByText('Mira Sommer').first().isVisible())
  check('Beim Anmelden öffnen: eingetragen, ohne Fenster', (await set(true)) === true && atLogin().length === 1 && atLogin()[0].includes('--quiet'), atLogin().join())
  check('Beim Anmelden öffnen: wieder ausgetragen', (await set(false)) === false && atLogin().length === 0, atLogin().join())
  await byHand.browser.close()
  await quit()

  // the installer puts the app among the programs of whoever is signed in: only where nobody has one of their own
  if (process.env.CI) {
    const setup = resolve('dist-installer/Contacts.exe'), to = join(process.env.LOCALAPPDATA, 'Programs', 'Contacts'), installed = join(to, 'Contacts.exe'), entry = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Contacts.lnk')
    const install = () => execFileSync(setup, ['/S'], { env, stdio: 'ignore' })
    const key = () => JSON.parse(readFileSync(join(to, 'resources/app/package.json'), 'utf8')).key
    install()
    check('Installiert, mit Eintrag im Startmenü', existsSync(installed) && existsSync(entry) && existsSync(join(to, 'Uninstall.exe')))
    check('Es ist die App für Windows', key() === run(process.execPath, 'scripts/appKey.ts', '.', 'win32').trim() && key() !== run(process.execPath, 'scripts/appKey.ts').trim(), key())
    spawn(installed, ['--quiet'], { env, stdio: 'ignore', detached: true }).unref()
    await until('Die installierte App läuft', () => servers().some((s) => s.includes(to)) || servers())
    writeFileSync(join(to, 'resources/alt.txt'), 'von einer älteren App')
    const from = Date.now()
    install()
    check('Der Installer beendet die laufende App und ersetzt sie', servers().length === 0 && existsSync(installed) && !existsSync(join(to, 'resources/alt.txt')), `${Date.now() - from} ms ${servers().join()}`)
    spawn(join(to, 'Uninstall.exe'), ['/S'], { env, stdio: 'ignore', detached: true }).unref()
    await until('Deinstalliert, das Startmenü ist wieder leer', () => (!existsSync(to) && !existsSync(entry)) || [existsSync(to), existsSync(entry)])
    check('Was jemand in der App hat, bleibt', existsSync(join(home, 'archiv.yaml')))
  }
}
process.exit(failed.length ? 1 : 0)
