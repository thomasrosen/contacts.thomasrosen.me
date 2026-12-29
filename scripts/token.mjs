import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

// Signs in to a server and prints a token, for scripts: it is good for half an hour and stands in for
// the password, which is in no address (src/server/sessions.ts).
//   curl -o backup.yjs "https://contacts.thomasrosen.me/parties/address-book/main/backup?key=$(npm run -s token)"
//   npm run -s token -- http://localhost:4748      (another server)

const VERSION = /VERSION = '(.*)'/.exec(readFileSync(new URL('../src/version.ts', import.meta.url), 'utf8'))?.[1] ?? ''
const url64 = (b) => Buffer.from(b).toString('base64url')

/** A new session at that server, with an account there. Throws if the password is wrong or the server can't be reached. */
export async function tokenFor(url, password, name = 'Skript', mail = '') {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const key = url64(await crypto.subtle.exportKey('raw', keys.publicKey))
  const res = await fetch(`${url.replace(/\/+$/, '')}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-contacts-version': VERSION }, body: JSON.stringify({ ...(mail && { mail }), password, name, kind: 'device', key }) })
  if (!res.ok) throw new Error(res.status === 401 ? 'Wrong e-mail address or password' : res.status === 429 ? 'Too many wrong passwords, wait 10 minutes' : `The server answered ${res.status}`)
  return (await res.json()).token
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tty = process.stdin.isTTY, lines = createInterface({ input: process.stdin, output: tty ? process.stderr : undefined, terminal: tty })
  const all = lines[Symbol.asyncIterator]()
  const ask = async (what) => (tty && process.stderr.write(`${what}: `), (await all.next()).value ?? '')
  const mail = (await ask('E-Mail-Adresse')).trim()
  // not shown while it is typed
  if (tty) lines._writeToOutput = () => {}
  const password = await ask('Passwort')
  lines.close()
  if (tty) process.stderr.write('\n')
  try {
    process.stdout.write(await tokenFor(process.argv[2] || 'https://contacts.thomasrosen.me', password, 'Skript', mail))
  } catch (err) {
    console.error(String(err.message ?? err))
    process.exit(1)
  }
}
