import { create } from 'zustand'
import { askAt } from './door'
import { mainServer, sources } from './servers'

/*
 * Whether entries can be made by chat (chat.ts), and through which server: only with a Claude that answers and is
 * paid for, which only a server can say (src/server/ai.ts, `chatReady`). It is the one signed in to, or any other
 * somebody is signed in to that has a key, such as the computer at home. Without one the app does not show the
 * chat at all. What was true last is kept, so that its line stands in the menu right away and does not come in later.
 */

const KEPT = 'chatReady', MINUTE = 60_000, PATIENCE = 15_000
/** the address of the server; '' is the one the app comes from */
const useReady = create<{ at: string | null }>(() => ({ at: globalThis.localStorage?.getItem(KEPT) ?? null }))
function say(at: string | null) {
  if (at === null) localStorage.removeItem(KEPT)
  else localStorage.setItem(KEPT, at)
  useReady.setState({ at })
}
const urls = () => [mainServer(), ...sources()].map((s) => s.url)
/** Still one somebody is signed in to. */
const there = (at: string | null) => at !== null && navigator.onLine && urls().includes(at)
export const useChatReady = () => there(useReady((s) => s.at))
/** Which server a conversation goes through. */
export const chatAt = () => useReady.getState().at ?? mainServer().url

/** Whether Claude answers there; undefined: the server was not reached. */
export async function chatReadyAt(url: string): Promise<boolean | undefined> {
  try {
    const res = await askAt(url, '/api/ai/chat', { signal: AbortSignal.timeout(PATIENCE) })
    // a server of an older version does not know it
    return res.ok && ((await res.json()) as { ready?: boolean }).ready === true
  } catch {
    return undefined
  }
}
let until = 0
/** Asks the servers, not again before some minutes have passed; `now`: in any case. */
export async function askChatReady(now = false): Promise<boolean> {
  const known = () => there(useReady.getState().at)
  if (!navigator.onLine || (!now && Date.now() < until)) return known()
  until = Date.now() + MINUTE
  const said = await Promise.all(urls().map(async (url) => ({ url, ready: await chatReadyAt(url) })))
  // none was reached: that says nothing about it
  if (said.every((s) => s.ready === undefined)) return known()
  const first = said.find((s) => s.ready)
  say(first?.url ?? null)
  if (first) until = Date.now() + 30 * MINUTE
  return known()
}
/** It refused although it was ready before. */
export const chatGone = () => say(null)
