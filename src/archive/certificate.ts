import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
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
/** On a Mac always the one that comes with it, not whichever is found first. */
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
    // the computer's name only below: a CN may have 64 characters at most
    writeFileSync(at('about'), `[req]\nprompt = no\ndistinguished_name = who\nx509_extensions = more\n[who]\nCN = Contacts Archiv\n[more]\nbasicConstraints = critical, CA:FALSE\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = serverAuth\nsubjectKeyIdentifier = hash\nsubjectAltName = DNS:localhost, DNS:${name}, IP:127.0.0.1, IP:::1\n`)
    execFileSync(OPENSSL, ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', at('key')], { stdio: 'pipe' })
    chmodSync(at('key'), 0o600)
    execFileSync(OPENSSL, ['req', '-new', '-x509', '-sha256', '-key', at('key'), '-days', String(DAYS), '-config', at('about'), '-out', at('cert')], { stdio: 'pipe' })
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
