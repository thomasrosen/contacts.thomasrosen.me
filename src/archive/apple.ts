import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OwnModel, OwnModelState } from '../server/ports'

/*
 * The model a Mac brings along (Apple Intelligence), asked through `fm`, which is part of macOS 27
 * (`man fm`). It runs on the Mac itself: free, without a limit, without the internet, and nothing it
 * reads leaves the computer. Nothing is installed for it and the app need not be built for it.
 *
 * - Before it answers anybody, somebody has to agree to Apple's terms once: `sudo fm license`. Until then
 *   every command ends with 69, and the app says what to do.
 * - A new `fm` is started for every question; the model itself stays loaded by the system. What is asked
 *   goes in over stdin, so no other program on the Mac sees it among the running ones.
 * - Everything together has to fit into 8,192 tokens (src/server/ai.ts sends it sentences in small groups).
 * - One question at a time: there is one model, two at once would only both be slower.
 */

const FM = '/usr/bin/fm'
/** has not agreed to the terms (`man fm`, LICENSE) */
const NOT_AGREED = 69
const MAX_OUT = 400_000
const MINUTE = 60_000
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }

type Ran = { code: number; out: string; err: string }
/** colours, which it also writes when nobody looks */
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim()

function run(command: string, args: string[], input = '', signal?: AbortSignal): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL', env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' } })
    let out = '', err = ''
    child.stdout.setEncoding('utf8').on('data', (d: string) => out.length < MAX_OUT && (out += d))
    child.stderr.setEncoding('utf8').on('data', (d: string) => err.length < MAX_OUT && (err += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? -1, out: plain(out), err: plain(err) }))
    // it may be gone before it has read everything
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/** undefined: this computer has no `fm` (no Mac, or an older macOS). `command` is another one only in tests. */
export function appleModel(command = process.env.CONTACTS_FM ?? (process.platform === 'darwin' ? FM : '')): OwnModel | undefined {
  if (!command || !existsSync(command)) return undefined

  let known: { state: Promise<OwnModelState>; until: number } | undefined
  /** `fm models` lists them, each with a tick or a cross and why it is not there. */
  const look = async (): Promise<OwnModelState> => {
    const { code, out } = await run(command, ['models'], '', AbortSignal.timeout(20_000))
    if (code === NOT_AGREED) return 'license'
    if (code !== 0) return 'none'
    const system = out.split('\n').find((line) => /\bsystem\b/i.test(line)) ?? out
    return /[✗✘✕×❌]|unavailable|not available|not ready|downloading/i.test(system) ? 'none' : 'ready'
  }
  const state = () => {
    if (!known || known.until < Date.now()) {
      const now = look().catch((): OwnModelState => 'none')
      known = { state: now, until: Date.now() + 5 * MINUTE }
      // turned on or agreed to in the meantime: seen soon
      void now.then((s) => s === 'ready' || (known = { state: now, until: Date.now() + MINUTE / 2 }))
    }
    return known.state
  }

  let line: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = line.then(work, work)
    line = mine.catch(() => {})
    return mine
  }

  const respond = async (ask: Parameters<OwnModel['say']>[0], file: string | undefined, signal?: AbortSignal, asForm = true): Promise<string> => {
    const form = asForm ? ask.schema : undefined
    // without a form it is told what one looks like, and the answer is searched for it (parseJson in src/server/ai.ts)
    const system = form || !ask.schema ? ask.system : `${ask.system}\n\nAnswer with JSON only, exactly of this form:\n${JSON.stringify(ask.schema)}`
    const args = ['respond', '--no-stream', '--greedy', ...(system.trim() ? [`--instructions=${system}`] : []), ...(form ? [`--schema=${JSON.stringify(form)}`] : []), ...(file ? [`--image=${file}`] : []), ...(ask.rewrites ? ['--guardrails=permissive-content-transformations'] : [])]
    const { code, out, err } = await run(command, args, ask.prompt, signal)
    if (code === 0 && out) return out
    if (code === NOT_AGREED) known = undefined
    // a form it does not take: once more without
    if (form && code !== NOT_AGREED && !signal?.aborted) return respond(ask, file, signal, false)
    throw new Error(`fm ${code}: ${(err || out || 'no answer').slice(0, 300)}`)
  }

  return {
    state,
    say: (ask, signal) =>
      inTurn(async () => {
        signal?.throwIfAborted()
        const type = ask.picture && TYPES[ask.picture.mime]
        if (ask.picture && !type) throw new Error('Not a picture it can read')
        // only this user can look into the folder
        const dir = ask.picture && (await mkdtemp(join(tmpdir(), 'contacts-ai-')))
        try {
          const file = dir && join(dir, `picture.${type}`)
          if (file) await writeFile(file, Buffer.from(ask.picture!.base64, 'base64'), { mode: 0o600 })
          return await respond(ask, file, signal)
        } finally {
          if (dir) await rm(dir, { recursive: true, force: true })
        }
      }),
  }
}
