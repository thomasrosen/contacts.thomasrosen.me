import { line, type Line } from './lines'
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, statfsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { tr, type Key } from '../i18n'
import { fmtBytes } from '../lib/bytes'
import { MIN_PASSWORD } from '../model/account'
import { Access, signIn } from '../model/session'
import { isAreaId } from '../model/areas/scope'
import { leaderOf, openArchive, serversOf, type Status } from './archive'
import { addressesOf, certificateFile, certificateOf, isTrusted, ownIps, trust } from './certificate'
import { asksToSort, claim, COMPUTER, configFile, databaseOf, DEFAULTS, isTooMuch, readConfig, readMark, stateOf, writeConfig, writeMark, writeWhole, type Config, type FolderState, type Mark, type Server } from './config'
import { cloudUrl, fileSessions, sessionFile } from './sessions'
import { isIP } from 'node:net'
import { hashPassword } from '../server/password'
import { bytesOf } from '../server/size'
import { Bucket, type R2 } from './r2'
import { Ears, isSpeechModel, speechModels, type SpeechStatus } from './speech'
import { speechChild } from './speechChild'
import { openDoor } from './web'
import { compare, VERSION } from '../version'

/*
 * The archive on a computer at home, as a program: `init` sets it up, `start` runs it.
 *
 * `start` only watches: as soon as the folder is there, and is the right one, it starts the server in
 * a process of its own (`run`), and ends it when the disk is gone. So a disk that is pulled out can
 * stop nothing but that process. With `--app` it talks to the app for the computer (src/desktop): JSON, one line each, how it
 * stands on its output and what is to be done on its input.
 *
 * Several can run on one computer, each with a file of settings of its own (`--config`).
 */

type State = 'setup' | 'running' | 'starting' | 'paused' | 'failed' | Exclude<FolderState, 'ok'>
export type Report = { state: State; why?: string; id?: string; database?: Config['database']; port?: number; folder?: string; name?: string; /** somebody can sign in from another device; since 1.44.0 */ account?: boolean; /** the same, as older pages ask for it */ password?: boolean; /** at the cloud */ signedIn?: boolean; /** where it can be reached */ addresses?: string[]; /** those of this computer in its networks */ ips?: string[]; address?: string; /** browsers on this computer take its certificate; undefined: can't be told */ trusted?: boolean; cloud?: string; /** those everything is kept the same with, the cloud among them; since 1.5.0 */ servers?: (Server & { connected?: boolean; /** it waits for a yes there; since 1.6.0 */ asked?: boolean })[]; network?: boolean; /** the rest of the YAML file, without what is secret; since 1.3.0 */ config?: Pick<Config, 'kind' | 'copies' | 'files' | 'host' | 'maxStorage' | 'r2' | 'as' | 'areas' | 'ignore' | 'apps' | 'https'> & { deletes: boolean; /** only those of videos; on its own, as an older page would take it for all and save it like that. since 1.27.0 */ deletesVideos?: boolean }; /** the whole address book is here, and everything from here is in the cloud */ whole?: boolean; status?: Status; /** which models could listen here, and how the chosen one stands; since 1.24.0 */ speech?: { models: ReturnType<typeof speechModels>; model?: string; now?: SpeechStatus }; lines: Line[] }
/** What the app shows, already in words. */
export type { Line }

const { values: given, positionals } = parseArgs({
  allowPositionals: true,
  options: { mail: { type: 'string' }, 'cloud-mail': { type: 'string' }, 'server-mail': { type: 'string' }, server: { type: 'string' }, 'server-password': { type: 'string' }, 'remove-server': { type: 'string' }, config: { type: 'string' }, app: { type: 'boolean' }, folder: { type: 'string' }, name: { type: 'string' }, port: { type: 'string' }, password: { type: 'string' }, cloud: { type: 'string' }, 'cloud-password': { type: 'string' }, network: { type: 'string' }, database: { type: 'string' }, as: { type: 'string' }, 'delete-in-cloud': { type: 'string' }, 'new-database': { type: 'boolean' }, kind: { type: 'string' }, copies: { type: 'string' }, host: { type: 'string' }, 'max-storage': { type: 'string' }, sort: { type: 'string' }, speech: { type: 'string' } },
})
const file = configFile(given.config), stateFile = file.replace(/\.ya?ml$/, '') + '.state.json'
/** what a server is called as long as nobody says otherwise */
const print = (text: string) => process.stdout.write(`${text}\n`)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- settings

export type Change = { /** 'true': yes, the folders in it may be replaced by those by date */ sort?: string; /** one more to keep everything the same with */ server?: string; 'server-mail'?: string; 'server-password'?: string; 'remove-server'?: string; folder?: string; name?: string; port?: string; database?: string; /** the first account of this server; with a new password it gives back the way in */ mail?: string; password?: string; /** whose it is, if that is known */ person?: string; 'person-name'?: string; cloud?: string; 'cloud-mail'?: string; 'cloud-password'?: string; network?: string; as?: string; /** where what turns up in the folder goes; none: the own area. since 2.1.0 */ areas?: string[]; 'delete-in-cloud'?: string; /** '': at all addresses */ host?: string; /** '': no limit */ 'max-storage'?: string; kind?: string; copies?: string; files?: string; /** an empty `secret` stays as it is */ r2?: R2; ignore?: string[]; apps?: string[]; /** '': none */ speech?: string; /** null: the one it makes itself */ https?: Config['https'] | null }
/** What is not said stays as it is. Throws when the folder can't be used. */
async function change(c: Change): Promise<Config> {
  const before = readConfig(file), folder = c.folder ? resolve(c.folder) : before?.folder
  if (!folder) throw new Error('no-folder')
  const moved = folder !== before?.folder
  const anew = (moved || before?.kind !== 'archive') && (c.kind ?? before?.kind ?? DEFAULTS.kind) === 'archive'
  if (anew) {
    // without looking into it nobody can tell whether it has to be asked
    if (!existsSync(folder)) throw new Error('no-folder')
    if (isTooMuch(folder)) throw new Error('too-much')
    if (c.sort !== 'true' && asksToSort(folder)) throw new Error('sort')
  }
  const originOf = (address: string) => new URL(/^https?:/.test(address) ? address : `https://${address}`).origin
  const url = c.cloud ? originOf(c.cloud) : (before?.cloud.url ?? DEFAULTS.cloud.url)
  if (c.database && c.database !== 'cloud' && c.database !== 'local') throw new Error('database')
  const mail = c.mail?.trim() ?? ''
  if (c.password || mail) {
    if (!/^[^\s@]+@[^\s@]+$/.test(mail)) throw new Error('mail')
    if ((c.password ?? '').length < MIN_PASSWORD) throw new Error('password')
  }
  const next: Config = {
    ...DEFAULTS,
    name: COMPUTER,
    password: '',
    ...before,
    folder,
    id: moved ? claim(folder) : before!.id,
    ...(c.name ? { name: c.name } : {}),
    ...(c.port ? { port: Number(c.port) || DEFAULTS.port } : {}),
    ...(mail ? { password: '', first: { mail, password: await hashPassword(c.password!), ...(c.person ? { person: c.person, name: c['person-name'] ?? '' } : {}) } } : {}),
    ...(c.database ? { database: c.database as Config['database'] } : {}),
    ...(c.network !== undefined ? { network: c.network === 'true' } : {}),
    ...(c.as !== undefined ? { as: c.as } : {}),
    ...(c.areas ? { areas: [...new Set(c.areas)].filter(isAreaId).slice(0, 50) } : {}),
    ...(c.host !== undefined ? { host: c.host || undefined } : {}),
    ...(c['max-storage'] !== undefined ? { maxStorage: c['max-storage'] || undefined } : {}),
    ...(c.kind ? { kind: c.kind as Config['kind'] } : {}),
    ...(c.copies ? { copies: Math.min(20, Math.max(1, Math.round(Number(c.copies)) || 1)) } : {}),
    ...(c.files ? { files: c.files as Config['files'] } : {}),
    ...(c.r2 ? { r2: { ...c.r2, secret: c.r2.secret || before?.r2?.secret || '' } } : {}),
    ...(c.ignore ? { ignore: c.ignore } : {}),
    ...(c.apps ? { apps: c.apps } : {}),
    ...(c.speech !== undefined ? { speech: isSpeechModel(c.speech) ? c.speech : undefined } : {}),
    ...(c.https ? { https: c.https } : {}),
    // the yes to deleting was for that cloud, not for another one
    cloud: { url, ...(before?.cloud.password !== undefined && url === before.cloud.url && !c['cloud-password'] ? { password: before.cloud.password } : {}), deleteOriginals: c['delete-in-cloud'] !== undefined ? c['delete-in-cloud'] === 'true' || (c['delete-in-cloud'] === 'videos' && 'videos') : url === before?.cloud.url && (before.cloud.deleteOriginals === true || (before.cloud.deleteOriginals === 'videos' && 'videos')) },
  }
  if (c.https === null) delete next.https
  // other devices come to an address book of its own: somebody has to be able to sign in
  if (next.network && !before?.network && !leaderOf(next) && !next.first && !next.password && !lastReport()?.account) throw new Error('account')
  if (c.speech && !next.speech) throw new Error('speech')
  if (next.host && !isIP(next.host)) throw new Error('host')
  if (next.maxStorage && !bytesOf(next.maxStorage)) throw new Error('size')
  if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535) throw new Error('port')
  if (!['archive', 'relay'].includes(next.kind) || !['folder', 'r2'].includes(next.files)) throw new Error('kind')
  if (next.https && !Object.values(next.https).every((f) => existsSync(f))) throw new Error('https')
  // only a cloud has originals anywhere else than on its disk
  if (next.kind === 'archive') next.files = 'folder'
  if (next.files === 'r2' && (c.r2 || before?.files !== 'r2')) {
    if (!next.r2?.bucket || !next.r2.key || !next.r2.secret) throw new Error('r2')
    await new Bucket(next.r2, next.id).check().catch((err) => {
      console.error(err)
      throw new Error('r2')
    })
  }
  // a database from before 1.3.0 does not say yet which cloud it belongs to
  const mark = readMark(folder)
  if (mark?.started && !mark.of && before?.cloud.url) writeMark(folder, { ...mark, of: cloudUrl(before) })
  // what was entered here before there was a cloud goes to it, too: both become one
  if (next.database === 'cloud' && before?.database !== 'cloud' && existsSync(databaseOf({ folder, database: 'local' })) && !existsSync(databaseOf({ folder, database: 'cloud' }))) {
    next.database = 'local'
    next.servers = [{ url, name: 'Cloud', kind: 'relay' }, ...(next.servers ?? []).filter((s) => s.url !== url)]
  }
  // first the session: with a wrong password everything stays as it was
  if (c['cloud-password']) await enter(next, c['cloud-mail'] ?? '', c['cloud-password'])
  if (c.server) {
    const at = originOf(c.server), { id, name, kind } = await enter(next, c['server-mail'] ?? '', c['server-password'] ?? '', at)
    if (id === next.id) throw new Error('server-same')
    // the same one at another address
    next.servers = [...(next.servers ?? []).filter((s) => s.url !== at && s.id !== id), { url: at, id, name, kind }]
    // the yes to deleting was for that cloud, not for this one
    if (next.database === 'local' && kind === 'relay' && next.servers.length === 1 && next.cloud.url !== at) next.cloud = { url: at, deleteOriginals: false }
  }
  if (c['remove-server']) {
    const at = originOf(c['remove-server'])
    next.servers = (next.servers ?? []).filter((s) => s.url !== at)
    if (!serversOf(next).some((s) => s.url === at)) await sessions.set(at, undefined)
  }
  if (anew) writeMark(folder, { ...readMark(folder)!, sorted: true })
  writeConfig(file, next)
  return next
}
const sessions = fileSessions(sessionFile(file))
const accessTo = (url: string) => new Access(sessions, url)
/** Signs in with an account there, once. Nothing of the password is kept. */
async function enter(c: Config, mail: string, password: string, url = cloudUrl(c)) {
  const now = await signIn(sessions, url, password, { name: c.name, kind: 'archive', ...(mail && { mail: mail.trim() }) })
  if (typeof now === 'string') throw new Error(`cloud-${now}`)
  return now.server
}
/** An older version wrote the password of the cloud down: it becomes a session, and is gone. */
async function exchangeOld(c: Config): Promise<Config> {
  const { password, ...cloud } = c.cloud
  if (!password) return c
  // once there are accounts it opens nothing any more: then somebody has to sign in
  await enter(c, '', password).catch((err: Error) => {
    if (err.message !== 'cloud-wrong') throw err
  })
  const next = { ...c, cloud }
  writeConfig(file, next)
  return next
}
const signedIn = (c: Config) => sessions.get(cloudUrl(c)).then((s) => !!s)
/** What is said when settings can't be used. */
const WHY: Record<string, Key> = { 'no-folder': 'archive.state-no-folder', 'cloud-wrong': 'archive.cloud-wrong', 'cloud-offline': 'archive.cloud-unreachable', 'cloud-often': 'archive.cloud-often', 'cloud-old': 'archive.cloud-outdated', 'cloud-newer': 'archive.cloud-newer', r2: 'archive.r2-refused', https: 'archive.https-refused', port: 'archive.port-wrong', host: 'archive.host-wrong', size: 'archive.size-wrong', 'server-same': 'archive.server-same', mail: 'accounts.mail-wrong', password: 'accounts.password-short', account: 'archive.account-missing', sort: 'archive.sort-needed', speech: 'archive.speech-unknown', 'too-much': 'archive.folder-too-much' }

const inWords = (err: unknown) => tr(WHY[(err as Error).message] ?? 'archive.folder-refused', { n: MIN_PASSWORD })
/** How it stood the last time, also for a program that only changes something. */
function lastReport(): Report | undefined {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8')) as Report
  } catch {
    return undefined
  }
}

async function init() {
  const known = readConfig(file)
  if (process.stdin.isTTY) {
    const lines = createInterface({ input: process.stdin, output: process.stdout }), ask = (text: Key, now = '') => new Promise<string>((r) => lines.question(`${tr(text)}${now ? ` [${now}]` : ''}: `, (a) => r(a.trim() || now)))
    given.folder ??= await ask('archive.folder', known?.folder)
    if (given.kind !== 'relay' && given.folder && given.folder !== known?.folder && asksToSort(resolve(given.folder))) {
      print(tr('archive.sort-about'))
      given.sort ??= String(/^[jy]/i.test(await ask('archive.sort-ask')))
    }
    given.database ??= await ask('archive.database', known?.database ?? DEFAULTS.database)
    if (given.database !== 'local') given.cloud ??= await ask('archive.cloud', known?.cloud.url ?? DEFAULTS.cloud.url)
    // its accounts are good here, too; without a cloud this one has its own
    const [mail, password] = given.database !== 'local' ? (['cloud-mail', 'cloud-password'] as const) : (['mail', 'password'] as const)
    given[mail] ??= await ask(known ? 'archive.mail-again' : 'archive.mail')
    if (given[mail]) given[password] ??= await ask('common.password')
    lines.close()
  }
  const c = await change(given)
  print(tr('archive.set-up', { file }))
  print(`${tr('archive.folder')}: ${c.folder}`)
}

// ---------------------------------------------------------------- the server itself

async function run() {
  const config = readConfig(file)
  if (!config) throw new Error('setup')
  /** the app on this computer gets in with it (desktop/); a new one with every start */
  const ticket = process.env.CONTACTS_TICKET || undefined
  const speeches = join(dirname(file), 'speech'), model = config.speech && isSpeechModel(config.speech) ? config.speech : undefined
  const say = (status: Status) => process.connected && process.send!({ ...status, speech: speech.status() } satisfies Told)
  // a disk that was pulled out shows here first: better to end than to go on with half of it
  process.on('uncaughtException', (err) => (console.error(err), process.exit(4)))
  process.on('unhandledRejection', (err) => (console.error(err), process.exit(4)))
  const secure = certificateOf(file, config)
  let told = false
  // chosen in the app: only that is changed in the file, whatever else was written there meanwhile
  const speech = new Ears(speeches, model, () => told && say(archive.status()), (speech) => writeConfig(file, { ...readConfig(file)!, speech }))
  const archive = await openArchive(config, accessTo, say, () => addressesOf(config, !!secure), ticket), door = openDoor(config, archive, secure, speech)
  const end = () => {
    door.close()
    void speech.stop()
    archive.stop()
    process.exit(0)
  }
  process.on('disconnect', end)
  process.on('SIGTERM', end)
  process.on('SIGINT', () => {})
  process.on('message', (m) => (m === 'scan' ? archive.folder.soon(0) : m === 'wake' ? archive.peers.wake() : m === 'end' ? end() : undefined))
  await door.listen()
  told = true
  say(archive.status())
}

// ---------------------------------------------------------------- the one that watches

const WORDS: Partial<Record<State, Key>> = { setup: 'archive.state-setup', starting: 'archive.state-starting', paused: 'archive.state-paused', failed: 'archive.state-failed', 'no-folder': 'archive.state-no-folder', 'wrong-folder': 'archive.state-wrong-folder', 'no-database': 'archive.state-no-database' }
type Told = Status & { speech?: SpeechStatus }
function linesOf(state: State, s: Told | undefined): Line[] {
  if (state !== 'running' || !s) return [line(WORDS[state] ?? 'archive.state-starting', undefined, { bad: !['starting', 'paused', 'setup'].includes(state) })]
  const { cloud, files, known, archived, reading, loading, previews, waiting, lost, faults } = s, out: Line[] = [], bad = { bad: true }
  const fit = cloud?.version ? compare(cloud.version) : 'fits', name = cloud?.name
  if (!cloud) out.push(line('archive.only-here'))
  else out.push(fit !== 'fits' ? line(fit === 'newer' ? 'archive.cloud-newer' : 'archive.cloud-outdated', undefined, bad) : cloud.rejected ? line('archive.cloud-rejected', { name }, bad) : !cloud.connected ? line('archive.cloud-offline', { name }) : cloud.outdated ? line('archive.cloud-outdated', undefined, bad) : !cloud.loaded ? line('archive.cloud-loading', { part: Math.round(cloud.part * 100) }, { part: cloud.part }) : cloud.asked ? line('archive.cloud-asked', { name }) : cloud.n > 1 ? line('archive.n-connected', { n: cloud.n }) : line('archive.cloud-connected', { name }))
  // is really everything there? Only when all entries are known and the folder was looked through
  const whole = !s.relay && known && (!cloud || cloud.loaded) && files.n > 0 && !s.absent && !reading.left
  out.push(line(whole ? 'archive.n-files-all' : 'archive.n-files', { n: files.n, size: files.bytes }))
  if (reading.left) out.push(line('archive.n-reading', { n: reading.left }, { part: reading.done / (reading.done + reading.left) }))
  if (s.over) out.push(line('archive.no-room', undefined, bad))
  else if (loading.full) out.push(line('archive.disk-full', undefined, bad))
  if (!s.relay && (!cloud || cloud.loaded) && s.absent > lost) out.push(line('archive.n-left', { n: s.absent - lost }))
  else if (cloud?.loaded && archived.missing) out.push(line('archive.n-missing', { n: archived.missing, size: archived.missingBytes }))
  if (previews && cloud) out.push(line('archive.n-previews', { n: previews }))
  if (waiting) out.push(line('archive.n-waiting', { n: waiting }))
  if (lost) out.push(line('archive.n-lost', { n: lost }, bad))
  if (s.speech?.state === 'loading') out.push(line('archive.speech-loading', { part: Math.round((s.speech.part ?? 0) * 100) }, { part: s.speech.part ?? 0 }))
  if (s.speech?.state === 'failed') out.push(line(s.speech.room ? 'archive.speech-no-room' : 'archive.speech-failed', undefined, bad))
  if (faults.length) out.push(line('archive.n-faults', { n: faults.length }, bad))
  if (s.tooMuch) out.push(line('archive.folder-too-much', undefined, bad))
  if (s.stuck) out.push(line('archive.n-stuck', { n: s.stuck }, bad))
  if (known && cloud?.loaded && cloud.connected && !archived.missing && !lost && !reading.left && !loading.left && !previews && !waiting) out.push(line('archive.all-done'))
  return out
}

function start() {
  let child: ChildProcess | undefined, state: State = 'starting', status: Told | undefined, why = '', fails = 0, next = 0
  let paused = false, /** until the disk was away once, or for a while */ released = 0, ended = false, last = ''
  let trusted: boolean | undefined, looked = 0, isIn = false
  const canEnter = (c: Config | undefined) => !!(c?.first || c?.password || status?.account)
  const report = () => {
    const c = readConfig(file)
    if (state === 'running' && Date.now() - looked > 60_000) {
      looked = Date.now()
      void isTrusted(file).then((now) => {
        if (now === trusted) return
        trusted = now
        report()
      })
    }
    const addresses = c && addressesOf(c, !!c.https || existsSync(certificateFile(file)))
    const taken = state === 'failed' && /EADDRINUSE/.test(why)
    const r: Report = { state, ...(why && !taken ? { why } : {}), id: c?.id, database: c?.database, port: c?.port, folder: c?.folder, name: c?.name ?? COMPUTER, account: canEnter(c), password: canEnter(c), signedIn: isIn, addresses, ips: ownIps(), address: addresses?.[0], trusted, cloud: c?.cloud.url, servers: c && serversOf(c).map((s) => ({ ...s, ...(state === 'running' ? status?.links?.find((l) => l.url === new URL(s.url).origin) : {}) })), network: c?.network, config: c && { kind: c.kind, copies: c.copies, files: c.files, host: c.host, maxStorage: c.maxStorage, ...(c.r2 ? { r2: { ...c.r2, secret: '' } } : {}), as: c.as, areas: c.areas, ignore: c.ignore, apps: c.apps, https: c.https, deletes: c.cloud.deleteOriginals === true, deletesVideos: c.cloud.deleteOriginals === 'videos' }, whole: status?.cloud && status.cloud.loaded && status.cloud.connected && !status.waiting, status, speech: { models: speechModels(), model: c?.speech, now: status?.speech }, lines: [...linesOf(state, status), ...(taken ? [line('archive.port-taken', { port: String(c?.port) }, { bad: true })] : [])] }
    const text = JSON.stringify(r)
    if (text === last) return
    last = text
    writeWhole(stateFile, text, 0o600)
    if (given.app) print(text)
    else print(`${new Date().toISOString().slice(0, 19)} ${state} ${r.lines.map((l) => l.text).join(' · ')}`)
  }
  /** The disk can hang: then it is not waited for. */
  const stop = async () => {
    const c = child
    child = status = undefined
    if (!c || c.exitCode !== null) return
    const gone = new Promise((r) => c.once('exit', r))
    if (c.connected) c.send('end')
    await Promise.race([gone, wait(4000)])
    if (c.exitCode === null) {
      console.error('the server did not end by itself')
      c.kill('SIGKILL')
    }
    await Promise.race([gone, wait(1000)])
  }
  const spawn = () => {
    state = 'starting'
    const errors: string[] = []
    const c = (child = fork(process.argv[1], ['run', '--config', file], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }))
    c.stderr!.on('data', (d: Buffer) => {
      process.stderr.write(d)
      errors.push(String(d))
      if (errors.length > 20) errors.shift()
    })
    c.on('message', (s) => {
      if (child !== c) return
      status = s as Told
      state = 'running'
      why = ''
      fails = 0
      report()
    })
    c.on('exit', () => {
      if (child !== c) return
      child = status = undefined
      state = 'failed'
      why = /^\s*(?:Error: )?(.*(?:EADDRINUSE|SQLITE|locked).*)$/m.exec(errors.join(''))?.[1] ?? errors.join('').trim().split('\n').find((l) => /Error/.test(l)) ?? ''
      next = Date.now() + Math.min(60_000, 2000 * 2 ** fails++)
    })
  }
  let turning = false, nextEnter = 0, nextRenew = 0
  const turn = async () => {
    if (turning || ended) return
    turning = true
    try {
      let config = readConfig(file)
      if (config?.cloud.password && config.database !== 'local' && Date.now() > nextEnter) {
        nextEnter = Date.now() + 60_000
        config = await exchangeOld(config).catch((err) => (console.error('cloud', err), config))
      }
      isIn = !!config && (await signedIn(config))
      const now = config ? stateOf(config) : undefined, local = config?.database === 'local', ready = !!config && (local || isIn || !!child)
      if (released && (now === 'no-folder' || Date.now() > released)) released = 0
      if (!config || !ready || now !== 'ok' || paused || released) {
        if (child) await stop()
        state = !config || !ready ? 'setup' : now !== 'ok' ? now! : 'paused'
        why = ''
        fails = next = 0
        // a disk that is away for months must not end the session
        if (config && isIn && Date.now() > nextRenew) {
          nextRenew = Date.now() + 6 * 60 * 60_000
          await accessTo(cloudUrl(config)).token().catch(() => {})
        }
      } else if (!child && Date.now() > next) spawn()
      report()
    } finally {
      turning = false
    }
  }
  const timer = setInterval(() => void turn(), 2000)
  const end = async () => {
    ended = true
    clearInterval(timer)
    await stop()
    process.exit(0)
  }
  process.on('SIGTERM', () => void end())
  process.on('SIGINT', () => void end())
  if (given.app) {
    const lines = createInterface({ input: process.stdin })
    lines.on('close', () => void end())
    lines.on('line', (line) => void hear(JSON.parse(line) as { do: string; set?: Change; n?: number }).catch((err) => console.error('app', err)))
  }
  async function hear(m: { do: string; set?: Change; n?: number }) {
    if (m.do === 'set') {
      let error = ''
      try {
        await change(m.set ?? {})
      } catch (err) {
        error = inWords(err)
        console.error('set', err)
      }
      print(JSON.stringify({ n: m.n, error }))
      if (!error) await stop()
      fails = next = 0
    } else if (m.do === 'pause' || m.do === 'resume') {
      paused = m.do === 'pause'
      released = 0
    } else if (m.do === 'release') released = Date.now() + 60_000
    else if (m.do === 'scan' || m.do === 'wake') child?.send(m.do)
    if (m.do === 'restart') await stop()
    if (m.do === 'new-database') renew()
    if (m.do === 'trust') {
      trust(file)
      looked = 0
    }
    await turn()
  }
  void turn()
}
/** The database is gone, the folder is there: everything comes again, from the cloud and out of the folder. */
function renew() {
  const c = readConfig(file)
  if (!c || stateOf(c) !== 'no-database') return
  const { [c.database === 'local' ? 'local' : 'started']: _, ...mark } = readMark(c.folder)!
  writeMark(c.folder, mark as Mark)
}
// ---------------------------------------------------------------- what is asked for

async function status() {
  if (!existsSync(stateFile)) return print(tr('archive.state-setup'))
  const r = JSON.parse(readFileSync(stateFile, 'utf8')) as Report
  for (const l of r.lines) print(`${l.bad ? '!' : ' '} ${l.text}`)
  if (r.why) print(`  ${r.why}`)
  if (r.folder && existsSync(r.folder)) {
    const { bavail, bsize } = statfsSync(r.folder)
    print(`  ${r.folder} (${tr('archive.free', { size: fmtBytes(bavail * bsize) })})`)
  }
}

const COMMANDS: Record<string, () => unknown> = {
  init,
  start() {
    if (given['new-database']) renew()
    start()
  },
  run,
  status,
  version: () => print(VERSION),
  set: async () => void (await change(given)),
  trust: () => print(trust(file) ? tr('archive.trusted') : tr('archive.trust-by-hand', { file: certificateFile(file) })),
  /** the process of a model that listens (speech.ts) */
  speech: () => isSpeechModel(positionals[1]) && speechChild(positionals[1], positionals[2]),
  where: () => print(`${file}\n${readConfig(file) ? databaseOf(readConfig(file)!) : ''}`),
}
const command = COMMANDS[positionals[0]]
if (command) Promise.resolve(command()).catch((err: Error) => (console.error(WHY[err.message] ? inWords(err) : err), process.exit(1)))
else print(tr('archive.usage'))
