import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/*
 * Tries out the built app on a Mac: previews of what only a Mac reads, and an archive on a disk of its
 * own that is ejected and comes back. With a cloud on this computer (`wrangler dev` with the built app,
 * its address in CLOUD, its password in CLOUD_PASSWORD), never with the real one.
 */

const root = mkdtempSync(join(tmpdir(), 'archiv-')), exe = 'dist-mac/Contacts Archiv.app/Contents/MacOS/Contacts Archiv', js = 'dist-mac/Contacts Archiv.app/Contents/Resources/contacts-archiv.mjs', helper = 'dist-mac/Contacts Archiv.app/Contents/Helpers/node'
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const { CLOUD, CLOUD_PASSWORD } = process.env
const failed = []
const check = (what, ok, more = '') => {
  console.log(ok ? '✓' : '✗', what, more)
  if (!ok) failed.push(what)
}
async function until(what, f, ms = 60_000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await f()
    if (last === true) return check(what, true)
    await wait(500)
  }
  check(what, false, JSON.stringify(last))
}

// ---------------------------------------------------------------- previews
const src = 'public/icons/512.png', heic = join(root, 'Bild.heic'), pdf = join(root, 'Blatt.pdf')
run('sips', '-z', '1800', '2400', src, '--out', join(root, 'gross.png'))
run('sips', '-s', 'format', 'heic', join(root, 'gross.png'), '--out', heic)
run('sips', '-s', 'format', 'pdf', src, '--out', pdf)
const film = run('bash', '-c', 'find /System/Library /Library -name "*.mov" -size +50k 2>/dev/null | head -1 || true').trim()
const maker = spawn(exe, ['--pictures'], { stdio: ['pipe', 'pipe', 'inherit'] }), answers = new Map()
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

// ---------------------------------------------------------------- the disk
const image = join(root, 'platte.dmg'), disk = '/Volumes/Archivtest', folder = join(disk, 'Fotos')
run('hdiutil', 'create', '-size', '300m', '-fs', 'APFS', '-volname', 'Archivtest', image)
const attach = () => run('hdiutil', 'attach', image, '-nobrowse')
attach()
mkdirSync(join(folder, 'Urlaub/Tag 1'), { recursive: true })
copyFileSync(heic, join(folder, 'Urlaub/Tag 1/Bild.heic'))
copyFileSync(pdf, join(folder, 'Blatt.pdf'))
const env = { ...process.env, CONTACTS_ARCHIVE: join(root, 'archiv.yaml'), CONTACTS_WINDOW_PICTURE: join(process.cwd(), 'dist-mac/fenster.png') }
const start = () => spawn(exe, [], { env, stdio: 'inherit' })
const stateFile = join(root, 'archiv.state.json')
const state = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {})
const library = async () => (await (await fetch(`${CLOUD}/parties/address-book/adressbuch-2/media?since=0`, { headers: { 'x-access-key': CLOUD_PASSWORD } })).json()).entries
const ended = (p) => new Promise((r) => p.once('exit', r))

let app = start()
await until('Beim ersten Mal öffnet sich das Fenster', () => state().state === 'setup' && existsSync('dist-mac/fenster.png'))
app.kill('SIGKILL')
await ended(app)
execFileSync(helper, ['--no-warnings', js, 'init', '--folder', folder, '--cloud', CLOUD, '--cloud-password', CLOUD_PASSWORD, '--password', 'nur-zum-testen', '--name', 'Testmac'], { env, stdio: ['ignore', 'inherit', 'inherit'] })
app = start()
await until('Läuft', () => state().state === 'running' || state())
await until('Beide Dateien in der Cloud, mit Vorschau, ohne Original', async () => {
  const all = await library()
  return (all.length === 2 && all.every((m) => m.away && m.preview === 'ok')) || all.map((m) => [m.name, m.preview, m.away])
})
check('Mit HTTPS und eigenem Zertifikat', /"id"/.test(run('bash', '-c', `curl -s --cacert '${join(root, 'archiv.cert.pem')}' https://localhost:4748/api/who || true`)))
check('Kein Passwort in den Einstellungen', !readFileSync(join(root, 'archiv.yaml'), 'utf8').includes(CLOUD_PASSWORD))
const before = (await library()).map((m) => m.id).sort().join()

const from = Date.now()
let out = ''
try {
  out = run('diskutil', 'unmount', disk)
} catch (err) {
  out = String(err.stderr ?? err)
}
check('Lässt sich auswerfen', !existsSync(folder), `${Date.now() - from} ms ${out.trim()}`)
await until('Sagt, dass der Ordner fehlt', () => state().state === 'no-folder' || state().state, 15_000)
if (existsSync(disk)) run('diskutil', 'unmount', 'force', disk)
attach()
renameSync(join(folder, 'Urlaub'), join(folder, 'Ferien'))
await until('Läuft wieder, sobald die Platte da ist', () => state().state === 'running' || state().state, 20_000)
await wait(8000)
const after = await library()
check('Verschobene Dateien bleiben dieselben', after.map((m) => m.id).sort().join() === before && after.every((m) => m.homes?.length === 1), JSON.stringify(after.map((m) => [m.name, m.homes])))
app.kill('SIGTERM')
await wait(4000)
const left = run('bash', '-c', 'pgrep -fl contacts-archiv.mjs || true').trim()
check('Nach dem Beenden läuft nichts weiter', !left, left)
console.log(statSync('dist-mac/Contacts-Archiv.zip').size, 'Bytes')
process.exit(failed.length ? 1 : 0)
