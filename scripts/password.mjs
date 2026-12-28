import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'

// Makes of a password what a server keeps instead of it (src/server/password.ts):
//   npm run -s password | npx wrangler secret put ACCESS_KEY
const salt = randomBytes(16), tty = process.stdin.isTTY
const lines = createInterface({ input: process.stdin, output: tty ? process.stderr : undefined, terminal: tty })
if (tty) {
  process.stderr.write('Passwort: ')
  // not shown while it is typed
  lines._writeToOutput = () => {}
}
lines.once('line', (password) => {
  lines.close()
  if (tty) process.stderr.write('\n')
  process.stdout.write(`pbkdf2:100000:${salt.toString('base64url')}:${pbkdf2Sync(password, salt, 100_000, 32, 'sha256').toString('base64url')}`)
})
