// only for a moment: at what does a start through Playwright hang on Windows?
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from '@playwright/test'
const windows = process.platform === 'win32', exe = resolve(windows ? 'dist-app/Contacts.exe' : 'dist-app/Contacts'), args = windows ? [] : ['--no-sandbox']
const home = mkdtempSync(join(tmpdir(), 'probe-')), env = { ...process.env, CONTACTS_HOME: home, CONTACTS_APP: process.env.CLOUD, CONTACTS_LANG: 'de' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const list = () => windows ? execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='Contacts.exe'" | ForEach-Object { "$($_.ProcessId) <$($_.ParentProcessId) $($_.CommandLine)" }`], { encoding: 'utf8' }) : execFileSync('bash', ['-c', 'ps -axo pid,ppid,command | grep dist-app/Contacts | grep -v grep || true'], { encoding: 'utf8' })
const state = () => { try { return readFileSync(join(home, 'Versionen/state.json'), 'utf8') } catch { return '-' } }
const quit = async () => { execFileSync(exe, [...args, '--quit'], { env, stdio: 'ignore' }); for (let n = 0; n < 20 && list().trim(); n++) await wait(300) }
async function launch(what) {
  const from = Date.now()
  try {
    const e = await _electron.launch({ executablePath: exe, args, env, timeout: 12_000 })
    const at = Date.now() - from
    await e.firstWindow({ timeout: 10_000 })
    console.log('PROBE', what, 'ok', at, Date.now() - from, state())
    return e
  } catch (err) {
    console.log('PROBE', what, 'HANGS', err.message.split('\n')[0], state(), '\n' + list().slice(0, 3000))
  }
}
let e = await launch('1 fresh home')
await quit()
e = await launch('2 same home, after --quit')
await e?.evaluate(({ app }) => app.quit()).catch(() => {})
await wait(1500)
await quit()
e = await launch('3 same home, after app.quit')
await quit()
spawn(exe, args, { env, stdio: 'ignore', detached: true }).unref()
await wait(4000)
console.log('PROBE by hand runs:', list().split('\n').filter(Boolean).length, 'processes')
await quit()
await launch('4 after a start by hand')
await quit()
process.exit(0)
