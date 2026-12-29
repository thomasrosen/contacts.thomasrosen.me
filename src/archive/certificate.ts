import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { DAY } from '../server/backups'
import type { Config } from './config'

/*
 * HTTPS for an archive at home. No authority gives out certificates for `localhost`, so it makes its
 * own, good for exactly this computer and nothing else (it can't vouch for other sites). Browsers take
 * it once this computer was told to trust it (`trust`): macOS asks for that itself.
 */

/** Apple takes none that is good for longer than 825 days. */
const DAYS = 800
/** On a Mac always the one that comes with it, not whichever is found first. Windows has none: `selfSigned`. */
const OPENSSL = process.platform === 'darwin' ? '/usr/bin/openssl' : 'openssl'
export type Secure = { cert: string; key: string }
const fileOf = (config: string, what: 'cert' | 'key') => config.replace(/\.ya?ml$/, '') + `.${what}.pem`
const quietly = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 }).trim()
  } catch {
    return ''
  }
}
/** `macbook.local`: how others at home find this computer whatever its address is. */
export const localName = () => `${((process.platform === 'darwin' && quietly('scutil', ['--get', 'LocalHostName'])) || hostname()).replace(/\..*$/, '').replace(/[^\w-]/g, '-')}.local`.toLowerCase()

// ---------------------------------------------------------------- without openssl

/** One piece of a certificate as it is written down (DER): what it is, how long, and the piece itself. */
function der(tag: number, ...parts: Uint8Array[]) {
  const body = Buffer.concat(parts), n = body.length
  return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255])]), body])
}
const seq = (...parts: Uint8Array[]) => der(0x30, ...parts)
/** The number of something everybody agreed on, like `2.5.4.3` for a name. */
function oid(dotted: string) {
  const [a, b, ...rest] = dotted.split('.').map(Number)
  const many = (n: number) => {
    const bytes = [n & 127]
    while ((n = Math.floor(n / 128)) > 0) bytes.unshift((n & 127) | 128)
    return bytes
  }
  return der(0x06, Buffer.from([a * 40 + b, ...rest.flatMap(many)]))
}
/** Up to 2049 with two digits for the year, as everybody reads it; after that with four. */
function time(at: Date) {
  const text = at.toISOString().replace(/[-:T]|\.\d+/g, '')
  return at.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(text.slice(2))) : der(0x18, Buffer.from(text))
}
const pem = (what: string, data: Buffer) => `-----BEGIN ${what}-----\n${data.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${what}-----\n`

/**
 * The same certificate as the two calls of openssl below make, written down here: for Windows, which
 * has no openssl. Signed with its own key, for `localhost` and `name`, and it can't vouch for anything else.
 */
export function selfSigned(name: string, from = new Date()): Secure {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const key = publicKey.export({ type: 'spki', format: 'der' }), ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'))
  const who = seq(der(0x31, seq(oid('2.5.4.3'), der(0x0c, Buffer.from('Contacts Archiv')))))
  const more = (id: string, critical: boolean, value: Uint8Array) => seq(oid(id), ...(critical ? [der(0x01, Buffer.from([0xff]))] : []), der(0x04, value))
  // a number nobody else has, and never a negative one
  const serial = randomBytes(16)
  serial[0] = (serial[0] & 0x7f) | 0x40
  const about = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ECDSA_SHA256,
    who,
    seq(time(from), time(new Date(from.getTime() + DAYS * DAY))),
    who,
    key,
    der(
      0xa3,
      seq(
        // not an authority
        more('2.5.29.19', true, seq()),
        // only to sign what it says itself
        more('2.5.29.15', true, der(0x03, Buffer.from([7, 0x80]))),
        // only as a server
        more('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))),
        // which key it is: the point on the curve is the end of the key, 65 bytes
        more('2.5.29.14', false, der(0x04, createHash('sha1').update(key.subarray(-65)).digest())),
        more('2.5.29.17', false, seq(der(0x82, Buffer.from('localhost')), der(0x82, Buffer.from(name)), der(0x87, Buffer.from([127, 0, 0, 1])), der(0x87, Buffer.from([...Array<number>(15).fill(0), 1])))),
      ),
    ),
  )
  const cert = seq(about, ECDSA_SHA256, der(0x03, Buffer.from([0]), sign('sha256', about, privateKey)))
  return { cert: pem('CERTIFICATE', cert), key: privateKey.export({ type: 'sec1', format: 'pem' }) as string }
}

/** Its own certificate, made when there is none or it ends soon. undefined: it can't make one here. */
export function certificateOf(config: string, c: Config): Secure | undefined {
  if (c.https) return { cert: readFileSync(c.https.cert, 'utf8'), key: readFileSync(c.https.key, 'utf8') }
  const cert = fileOf(config, 'cert'), key = fileOf(config, 'key'), name = localName()
  const read = () => ({ cert: readFileSync(cert, 'utf8'), key: readFileSync(key, 'utf8') })
  if (existsSync(cert) && existsSync(key)) {
    const now = new X509Certificate(readFileSync(cert))
    if (Date.parse(now.validTo) - Date.now() > 30 * DAY && now.checkHost(name)) return read()
  }
  const work = mkdtempSync(join(dirname(config), '.cert-'))
  try {
    const at = (f: string) => join(work, f)
    if (process.platform === 'win32') {
      const made = selfSigned(name)
      writeFileSync(at('key'), made.key, { mode: 0o600 })
      writeFileSync(at('cert'), made.cert)
    } else {
      // the computer's name only below: a CN may have 64 characters at most
      writeFileSync(at('about'), `[req]\nprompt = no\ndistinguished_name = who\nx509_extensions = more\n[who]\nCN = Contacts Archiv\n[more]\nbasicConstraints = critical, CA:FALSE\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = serverAuth\nsubjectKeyIdentifier = hash\nsubjectAltName = DNS:localhost, DNS:${name}, IP:127.0.0.1, IP:::1\n`)
      execFileSync(OPENSSL, ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', at('key')], { stdio: 'pipe' })
      chmodSync(at('key'), 0o600)
      execFileSync(OPENSSL, ['req', '-new', '-x509', '-sha256', '-key', at('key'), '-days', String(DAYS), '-config', at('about'), '-out', at('cert')], { stdio: 'pipe' })
    }
    renameSync(at('key'), key)
    renameSync(at('cert'), cert)
    return read()
  } catch (err) {
    console.error('certificate', err)
    return undefined
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Whether browsers on this computer take it; undefined: can't be told. Takes seconds now and then, so nobody waits for it. */
export async function isTrusted(config: string): Promise<boolean | undefined> {
  const cert = fileOf(config, 'cert')
  if (process.platform !== 'darwin' || !existsSync(cert)) return undefined
  return new Promise((done) => execFile('security', ['verify-cert', '-c', cert, '-p', 'ssl', '-s', 'localhost', '-l', '-L', '-q'], { timeout: 10_000 }, (err) => done(!err)))
}
/** Asks macOS to trust it for this user, which asks the person. false: it has to be done by hand. */
export const trust = (config: string) => process.platform === 'darwin' && spawnSync('security', ['add-trusted-cert', '-r', 'trustRoot', '-p', 'ssl', '-k', join(homedir(), 'Library/Keychains/login.keychain-db'), fileOf(config, 'cert')]).status === 0
export const certificateFile = (config: string) => fileOf(config, 'cert')

/** The addresses of this computer in its networks. */
export const ownIps = () => Object.values(networkInterfaces()).flat().flatMap((n) => (n && !n.internal && n.family === 'IPv4' ? [n.address] : []))
/** Where it can be reached: from this computer, and at home if it is let. */
export function addressesOf({ port, network, host }: Pick<Config, 'port' | 'network' | 'host'>, secure: boolean): string[] {
  const here = [...(secure ? [`https://localhost:${port}`] : []), `http://localhost:${port}`]
  if (!network || !secure) return here
  return [...here, ...(host ? [host] : [localName(), ...ownIps()]).map((h) => `https://${h}:${port}`)]
}
