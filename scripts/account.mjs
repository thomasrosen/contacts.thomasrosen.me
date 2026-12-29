import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'

// The account a server is set up with: asks for e-mail address and password and writes what the server keeps of
// them, never the password itself (`firstOf` in src/server/accounts.ts):
//   npm run -s account | npx wrangler secret put FIRST_ACCOUNT
// It is good once. Set anew it is good once more, for whoever forgot the password of the only super admin.

const MIN = 10
const tty = process.stdin.isTTY, lines = createInterface({ input: process.stdin, output: tty ? process.stderr : undefined, terminal: tty })
const show = lines._writeToOutput?.bind(lines), all = lines[Symbol.asyncIterator]()
const ask = async (what, hidden) => {
  if (tty) process.stderr.write(`${what}: `)
  // a password is not shown while it is typed
  if (tty) lines._writeToOutput = hidden ? () => {} : show
  const { value = '' } = await all.next()
  if (tty && hidden) process.stderr.write('\n')
  return value
}
const stop = (why) => {
  console.error(why)
  process.exit(1)
}
const mail = (await ask('E-Mail-Adresse')).trim().toLowerCase()
if (!/^[^\s@]+@[^\s@]+$/.test(mail)) stop('Das ist keine E-Mail-Adresse.')
const password = await ask(`Passwort (mindestens ${MIN} Zeichen)`, true)
if (password.length < MIN) stop(`Das Passwort braucht mindestens ${MIN} Zeichen.`)
if (tty && (await ask('Noch einmal', true)) !== password) stop('Das war nicht dasselbe.')
lines.close()
const salt = randomBytes(16)
process.stdout.write(`${mail} pbkdf2:100000:${salt.toString('base64url')}:${pbkdf2Sync(password, salt, 100_000, 32, 'sha256').toString('base64url')}`)
