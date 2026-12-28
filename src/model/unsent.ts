import * as Y from 'yjs'
import { ask, onServer, serverState } from '@/browser/page'
import { fmtBytes } from '@/lib/bytes'
import { tr } from '../i18n'
import { handedOver, mediaOf, transfers } from './mediaStore'
import { flushTexts } from './mediaText'
import { keptHere } from './sync'
import type { Clocks, Unsent } from './unsentIn'
import { waitingChanges } from './waiting'

/*
 * What only this browser has yet: changes to the address book, and files. Its server stores
 * everything as soon as it is made, so neither a reload nor an update loses it; the cloud gets it
 * when it can be reached.
 */

// ---------------------------------------------------------------- what the cloud has

let known: { bytes: Uint8Array; clocks: Clocks } | null = null
/** As far as this browser knows: up to which change of whom the cloud has everything. null: never heard. */
export function serverHas(): Clocks | null {
  const bytes = serverState()?.peers[0]?.has
  if (!bytes) return null
  if (known?.bytes !== bytes) known = { bytes, clocks: Y.decodeStateVector(bytes) }
  return known.clocks
}
/** Asks the cloud what it has. false: not reached. */
export const askServer = async (): Promise<boolean> => (await ask('/device/probe')).json()
export const onServerHas = (f: () => void) => onServer('state', f)

// ---------------------------------------------------------------- files, and all together

const WHAT = { entry: 'unsent.details', stream: 'unsent.details', text: 'unsent.text', found: 'unsent.found-text' } as const

/** Photos and files, what was changed about them, and texts in them. */
export function unsentFiles(): Unsent[] {
  const out = new Map<string, Unsent>()
  const add = (id: string, title: string, what: string) => {
    const known = out.get(id)
    if (!known) out.set(id, { id, title, kind: tr('unsent.file'), what: [what], n: 1 })
    else if (!known.what.includes(what)) out.set(id, { ...known, what: [...known.what, what], n: known.n + 1 })
  }
  for (const { id, name, size } of transfers()) add(id, name, tr('unsent.file-size', { size: fmtBytes(size) }))
  let pictures = 0
  for (const { id, what } of waitingChanges()) {
    if (what === 'photo') pictures++
    // a new file is said once
    else if (what !== 'entry' || !out.has(id)) add(id, mediaOf(id)?.name ?? tr('unsent.file'), tr(WHAT[what]))
  }
  if (pictures) out.set('pictures', { id: 'pictures', title: tr('unsent.n-pictures', { n: pictures }), kind: '', what: [], n: pictures })
  return [...out.values()]
}

/** Only the changes, to be put back in with "Backup (.yjs)…"; what is in it already does no harm. */
export const unsentUpdate = (doc: Y.Doc) => Y.encodeStateAsUpdate(doc, Y.encodeStateVector(serverHas() ?? new Map()))

/** Makes sure that all of it is really stored in this browser. false: it keeps nothing. */
export async function keepAll(): Promise<boolean> {
  const all = await handedOver()
  await flushTexts()
  return (await keptHere()) && all
}
