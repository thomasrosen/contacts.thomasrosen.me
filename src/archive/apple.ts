import { spawn } from 'node:child_process'
import type { OwnModel, OwnModelState } from '../server/ports'

/*
 * The model a Mac brings along (Apple Intelligence). It runs on the Mac itself: free, without a limit,
 * without the internet, and nothing it reads leaves the computer. The small program in the Mac app asks it
 * (desktop/mac/Model.swift): nobody has to agree to or install anything. It needs macOS 27 and Apple
 * Intelligence turned on; everywhere else there is no such model and the others answer.
 *
 * - The program is started for every question; the model itself stays loaded by the system. The question
 *   goes in over stdin, so no other program on the Mac sees it among the running ones.
 * - Everything together has to fit into 8,192 tokens (src/server/ai.ts sends it sentences in small groups).
 * - One question at a time: there is one model, two at once would only both be slower.
 */

const MINUTE = 60_000
type Answer = { state?: OwnModelState; text?: string; error?: string }

/** `command`: the program and its arguments, as JSON. undefined: there is none, this is not the Mac app. */
export function appleModel(command = process.env.CONTACTS_MODEL ?? ''): OwnModel | undefined {
  if (!command) return undefined
  const [program, ...args] = JSON.parse(command) as string[]

  const ask = (question: object, signal?: AbortSignal) =>
    new Promise<Answer>((resolve, reject) => {
      const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'], signal, killSignal: 'SIGKILL' })
      let out = ''
      child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d))
      child.on('error', reject)
      child.on('close', (code) => {
        try {
          resolve(JSON.parse(out) as Answer)
        } catch {
          // an app from before this knows nothing of it and ends at once
          reject(new Error(`The model gave no answer (${code})`))
        }
      })
      // it may be gone before it has read everything
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify(question))
    })

  let known: { state: Promise<OwnModelState>; until: number } | undefined
  const state = () => {
    if (!known || known.until < Date.now()) {
      const now = ask({}, AbortSignal.timeout(20_000)).then((a) => a.state ?? 'none').catch((): OwnModelState => 'none')
      known = { state: now, until: Date.now() + 5 * MINUTE }
      // turned on in the meantime: seen soon
      void now.then((s) => s === 'ready' || (known = { state: now, until: Date.now() + MINUTE / 2 }))
    }
    return known.state
  }

  let line: Promise<unknown> = Promise.resolve()
  return {
    state,
    say: ({ picture, ...question }, signal) => {
      const mine = line.then(async () => {
        signal?.throwIfAborted()
        const { text, error } = await ask({ ...question, ...(picture ? { picture: picture.base64 } : {}) }, signal)
        if (!text) throw new Error(error?.slice(0, 300) || 'The model gave no answer')
        return text
      })
      line = mine.catch(() => {})
      return mine
    },
  }
}
