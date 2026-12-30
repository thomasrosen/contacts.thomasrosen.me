import { execFileSync } from 'node:child_process'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { parse, stringify } from 'yaml'
import { uid } from '../model/ids'
import type { First } from '../server/accounts'
import type { Frees } from '../server/homes'
import type { ServerKind } from '../server/kinds'
import type { R2 } from './r2'
import type { SpeechModel } from './speech'

/*
 * What is set for an archive: one YAML file on this computer. The folder of the archive has a small
 * file of its own that says which archive it is, so that another folder, an empty one, or a disk that
 * is not there is never taken for it.
 */

export type Config = {
  /** the archive's own, for good; it stands in its folder, too */
  id: string
  name: string
  /**
   * archive: keeps every original for good, reads what lies in the folder, and gets what the cloud has.
   * relay: a cloud. Takes what it is sent, and deletes its own copy as soon as enough others have it: with
   * an address book of its own (`database: local`) `copies` archives that are set to that, else the cloud.
   */
  kind: 'archive' | 'relay'
  copies: number
  /** where the originals of a cloud lie: below `folder`, or in a bucket */
  files: 'folder' | 'r2'
  r2?: R2
  folder: string
  port: number
  /** the first account of a server that has its own (`leaderOf`): e-mail address and a hash of the password. Good once (src/server/accounts.ts). */
  first?: First
  /** up to 1.38: the password of this server, only a hash of it. Opens nothing once there is an account. */
  password: string
  /** false: only this computer reaches it */
  network: boolean
  /** with `network`: only at this address of the computer; else at all of them */
  host?: string
  /** "500 GB": the most everything of this server may take. Then nothing more is fetched; nothing is ever deleted for it. */
  maxStorage?: string
  https?: { cert: string; key: string }
  /** pages that may ask it */
  apps: string[]
  /**
   * cloud: the address book is the one of `cloud`, this server has a copy and brings its files.
   * local: it is only here, there is no other one. Each has a database file of its own in the folder,
   * so that changing this never mixes two address books.
   */
  database: 'cloud' | 'local'
  /**
   * Others with which everything is kept the same, any number of them. The first time, what is here and what
   * is there become one. With `database: cloud` they come on top of that cloud.
   */
  servers?: Server[]
  /** where the address book comes from (`database: cloud`) */
  cloud: {
    url: string
    /** only until it was said once: then there is a session (sessions.ts), and it is gone from here */
    password?: string
    /** The cloud deletes its original of a file as soon as it lies here, whole and read once more just now. `videos`: only those of videos, whose small version stays there. */
    deleteOriginals: Frees
  }
  /** who added what lies in the folder: the ID of a person */
  as?: string
  /**
   * The areas (src/model/areas) what turns up in the folder goes into. None said: only the own area of `as`, else of
   * whoever this server is signed in as, so that nobody else sees it before somebody decides so.
   */
  areas?: string[]
  /** the model that writes down here what is said in recordings (speech.ts); none: a cloud does it, if there is one */
  speech?: SpeechModel
  /** names that are left out, "*" for anything */
  ignore: string[]
}

export type Server = { url: string; /** its own, for good */ id?: string; name: string; kind: ServerKind }

const APP = 'https://contacts.thomasrosen.me'
export const DEFAULTS: Omit<Config, 'id' | 'folder' | 'password'> = { name: 'Archiv', kind: 'archive', copies: 1, files: 'folder', port: 4748, network: false, apps: [APP], database: 'cloud', cloud: { url: APP, deleteOriginals: false }, ignore: [] }
const quietly = (cmd: string, args: string[]) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000 }).trim()
  } catch {
    return ''
  }
}
/** What the network calls this computer: often the router's idea, like `Mac.fritz.box`. */
const IN_NETWORK = hostname().replace(/\.local$/, '')
/** What its owner calls it (System Settings → General → About). '' when only the network has a name for a Mac. */
export const COMPUTER = process.platform === 'darwin' ? quietly('scutil', ['--get', 'ComputerName']) : IN_NETWORK.replace(/\..*$/, '')

/** Where the app for the computer has it, too (desktop/shell.cjs). */
const SETTINGS = process.platform === 'darwin' ? join(homedir(), 'Library/Application Support/Contacts Archiv') : process.platform === 'win32' ? join(process.env.APPDATA || join(homedir(), 'AppData/Roaming'), 'Contacts Archiv') : join(homedir(), '.config/contacts-archiv')
export const configFile = (given = process.env.CONTACTS_ARCHIVE) => resolve(given || join(SETTINGS, 'archiv.yaml'))

export function readConfig(file: string): Config | undefined {
  if (!existsSync(file)) return undefined
  const c = (parse(readFileSync(file, 'utf8')) ?? {}) as Partial<Config>
  if (!c.id || !c.folder) return undefined
  // up to 1.1.0 the network's name was taken
  return { ...DEFAULTS, password: '', ...c, name: !c.name || c.name === IN_NETWORK ? COMPUTER : c.name, cloud: { ...DEFAULTS.cloud, ...c.cloud } } as Config
}
/** All of it or nothing: never half a file. */
export function writeWhole(file: string, text: string, mode?: number) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.new`, text, { mode })
  if (mode) chmodSync(`${file}.new`, mode)
  renameSync(`${file}.new`, file)
}
const ABOUT = `# Contacts: das Archiv auf diesem Computer. Nach einer Änderung neu starten.
# Hier steht kein Passwort: Das des ersten Kontos (first) nur als Prüfsumme, das der Cloud wird nicht aufbewahrt.
#
# Konten: Mit einer Cloud gelten deren Konten auch hier. Ohne Cloud braucht es ein eigenes, sobald andere Geräte
# herkommen sollen: set --mail adresse --password …
#
# database: cloud = das Adressbuch der Cloud, hier liegt eine Kopie. local = ein eigenes auf diesem Computer.
#
# servers: Mit ihnen wird alles abgeglichen, beliebig viele. Beim ersten Mal werden beide Adressbücher
# zusammengefügt. Hinzufügen: set --server adresse --server-password …, entfernen: set --remove-server adresse
#
# kind: archive = behält jedes Original und liest, was im Ordner liegt. relay = arbeitet wie eine Cloud: nimmt
# Dateien an und löscht die eigene Kopie wieder, sobald sie auf so vielen Archiven liegt, wie copies sagt, und
# diese das erlauben (deleteOriginals dort). Was im Ordner schon lag, bleibt immer.
#
# network: false = hört nur auf 127.0.0.1, also nur für diesen Computer. true = auch für andere Geräte im
# Netzwerk, auf allen Adressen (0.0.0.0) oder nur auf der in host. port: normal 4748.
#
# speech: parakeet oder whisper = schreibt auf diesem Computer auf, was in Aufnahmen gesagt wird. Das Modell (rund
# 600 MB) lädt er einmal in den Ordner speech neben dieser Datei. Ohne Angabe macht es die Cloud, wenn es eine gibt.
#
# maxStorage: so viel darf alles zusammen belegen, zum Beispiel 500 GB. Ist es voll, holt es nichts mehr aus der
# Cloud. Gelöscht wird deswegen nichts. Ohne Angabe zählt, was auf der Festplatte frei ist.
#
# files: folder = im Ordner. r2 = Originale einer Cloud (kind: relay) in einem Bucket bei Cloudflare R2, mit
# r2: { account, bucket, key, secret }. Dort nur unter contacts/<id>/.
#
# cloud, deleteOriginals: Mit true löscht die Cloud ihr Original einer Datei, sobald es in diesem Ordner
# liegt und gerade noch einmal ganz gelesen und verglichen wurde. Vorschauen und Einträge bleiben.
# Mit videos gilt das nur für Videos: In der Cloud bleibt dann die kleine Version zum Ansehen.
# Danach ist das Original nur noch hier: Geht die Platte kaputt, ist es weg. Normal ist false.
`
export const writeConfig = (file: string, c: Config) => writeWhole(file, ABOUT + stringify(c), 0o600)

export function hashed(password: string) {
  const salt = randomBytes(16)
  return `scrypt:${salt.toString('base64')}:${scryptSync(password, salt, 32).toString('base64')}`
}
export function isPassword(given: string, stored: string) {
  const [kind, salt, sum] = stored.split(':')
  if (kind !== 'scrypt' || !given) return false
  return timingSafeEqual(scryptSync(given, Buffer.from(salt, 'base64'), 32), Buffer.from(sum, 'base64'))
}

// ---------------------------------------------------------------- the folder

/** Everything of the server itself, in the folder of the archive. */
export const OWN = '.contacts'
export const markOf = (folder: string) => join(folder, OWN, 'archiv.json')
export type Kept = Pick<Config, 'folder' | 'database'>
export const databaseOf = ({ folder, database }: Kept) => join(folder, OWN, database === 'local' ? 'local.db' : 'archiv.db')
export type Mark = { id: string; /** there was a database once: that of the cloud, */ started?: boolean; /** at this address, */ of?: string; /** and the one that is only here */ local?: boolean; /** somebody said yes to it, or it was empty: everything in it is put into folders by date (scan.ts) */ sorted?: boolean }
export function readMark(folder: string): Mark | undefined {
  try {
    return JSON.parse(readFileSync(markOf(folder), 'utf8')) as Mark
  } catch {
    return undefined
  }
}
export const writeMark = (folder: string, mark: Mark) => writeWhole(markOf(folder), JSON.stringify(mark))

export type FolderState = 'ok' | /** not there: the disk is away */ 'no-folder' | /** there, but not this archive */ 'wrong-folder' | /** the archive without its database */ 'no-database'
export function stateOf({ folder, id, database }: Kept & { id: string }): FolderState {
  if (!existsSync(folder)) return 'no-folder'
  const mark = readMark(folder)
  if (mark?.id !== id) return 'wrong-folder'
  return (database === 'local' ? mark.local : mark.started) && !existsSync(databaseOf({ folder, database })) ? 'no-database' : 'ok'
}
/** Somebody has files or folders in it. What is hidden does not count. */
const isFilled = (folder: string) => readdirSync(folder).some((name) => !/^\.|^(Thumbs\.db|desktop\.ini|Icon\r)$/i.test(name))
/** Folders somebody made would get lost in it: only with a yes. */
export const asksToSort = (folder: string) => existsSync(folder) && !readMark(folder)?.sorted && isFilled(folder)
/** Never the home folder, or one it lies in: programs keep their files there. */
export function isTooMuch(folder: string) {
  const at = realpathSync(folder), home = realpathSync(homedir())
  return home === at || home.startsWith(at.endsWith(sep) ? at : at + sep)
}
/** Makes a folder an archive, or finds out which one it is. Nothing in it is touched. */
export function claim(folder: string): string {
  if (!existsSync(folder)) throw new Error('no-folder')
  const known = readMark(folder)
  if (known) return known.id
  const id = uid()
  writeMark(folder, { id })
  return id
}
