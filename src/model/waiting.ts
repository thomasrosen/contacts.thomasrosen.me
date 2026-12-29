import { useSyncExternalStore } from 'react'
import { onServer, serverState } from '../browser/page'
import type { Fault, Waiting, WaitingChange } from '../server/peerTypes'
import { reasonOf } from './sendReason'

/*
 * What the server of this browser still has to send to the cloud (src/server/peers.ts), as it said
 * last. Of several servers what the first one, the cloud, does not have yet counts.
 */

const cloud = () => serverState()?.peers[0]
/** Files on their way, by the id of their entry. */
let files = new Map<string, Waiting>()
let changes: WaitingChange[] = []
const parts = new Map<string, number>()
let version = 0
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
/** Many times a second while files are sent: said a few times. */
const soon = () => {
  timer ??= setTimeout(() => {
    timer = undefined
    version++
    listeners.forEach((f) => f())
  }, 150)
}
let sent: ((ids: string[]) => void) | undefined
/** Hears which files have arrived. */
export const onSent = (f: typeof sent) => void (sent = f)

onServer('state', () => {
  const before = files
  files = new Map((cloud()?.files ?? []).map((f) => [f.id, f]))
  changes = cloud()?.changes ?? []
  const gone = [...before.keys()].filter((id) => !files.has(id))
  gone.forEach((id) => parts.delete(id))
  if (gone.length) sent?.(gone)
  soon()
})
onServer('progress', (id, part) => {
  parts.set(id, part)
  soon()
})

export const onWaiting = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const useWaiting = () => useSyncExternalStore(onWaiting, () => version)
export const waitingFiles = () => files
export const waitingChanges = () => changes
export const partOf = (id: string) => parts.get(id) ?? 0
export const textOf = (fault: Fault | undefined) => (fault ? reasonOf(fault) : undefined)
/** Why something of a thing was not sent yet. */
export const faultOfChange = (id: string) => textOf(changes.find((c) => c.id === id && c.fault)?.fault)
