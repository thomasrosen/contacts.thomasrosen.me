import { create } from 'zustand'
import { askMain } from './door'
import { mainServer } from './servers'

/*
 * Whether entries can be made by chat (chat.ts): only with a Claude that answers and is paid for, which only the
 * server can say (src/server/ai.ts, `chatReady`). Without one the app does not show the chat at all. What was
 * true last is kept, so that its line stands in the menu right away and does not come in later.
 */

const KEPT = 'chatReady'
/** where it is ready: the address of a server (it can be another one next time) */
const useReady = create<{ at: string | null }>(() => ({ at: globalThis.localStorage?.getItem(KEPT) ?? null }))
function say(ready: boolean, url = mainServer().url) {
  if (ready) localStorage.setItem(KEPT, url)
  else localStorage.removeItem(KEPT)
  useReady.setState({ at: ready ? url : null })
}
export const useChatReady = () => useReady((s) => s.at === mainServer().url) && navigator.onLine

const MINUTE = 60_000
let until = 0
/** Asks the server, not again before some minutes have passed; `now`: in any case. */
export async function askChatReady(now = false): Promise<boolean> {
  const { url } = mainServer(), known = () => useReady.getState().at === url
  if (!navigator.onLine || (!now && Date.now() < until)) return known()
  until = Date.now() + MINUTE
  try {
    const res = await askMain('/api/ai/chat')
    // a server of an older version does not know it
    const ready = res.ok && ((await res.json()) as { ready?: boolean }).ready === true
    say(ready, url)
    if (ready) until = Date.now() + 30 * MINUTE
  } catch {
    // not reached: that says nothing about it
  }
  return known()
}
/** It refused although it was ready before. */
export const chatGone = () => say(false)
