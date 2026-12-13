import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { resolveWho, whoName } from '@/model/ops'
import type YProvider from 'y-partyserver/provider'

/** Re-render on every change of the document (local or remote). */
export function useDocVersion(doc: Y.Doc) {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const f = () => setVersion((v) => v + 1)
    doc.on('update', f)
    return () => doc.off('update', f)
  }, [doc])
  return version
}

export type PresenceState = {
  /**
   * id: the person this session belongs to. Older app versions only send `name`, which may itself be a
   * person id (when their copy wasn't synced yet), so receivers resolve both against their own document.
   */
  user?: { id?: string; name: string; color: string }
  /** person or connection the user is looking at */
  focus?: string | null
}

/** One person with all the sessions (tabs, devices) they currently have open. */
export type OnlinePerson = { id: string; name: string; color: string; sessions: PresenceState[] }

/**
 * Open sessions grouped by person, names looked up in this device's document (not taken from the
 * sender, whose copy may not have been synced yet). Live only, nothing is stored.
 */
export function onlinePeople(doc: Y.Doc, presence: PresenceState[]): OnlinePerson[] {
  const byId = new Map<string, OnlinePerson>()
  for (const s of presence) {
    if (!s.user) continue
    const id = resolveWho(doc, s.user.id || s.user.name) || s.user.name
    const entry = byId.get(id)
    if (entry) entry.sessions.push(s)
    else byId.set(id, { id, name: whoName(doc, id), color: s.user.color, sessions: [s] })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Other people currently online (Yjs awareness, not persisted). */
export function usePresence(provider: YProvider) {
  const [states, setStates] = useState<[number, PresenceState][]>([])
  useEffect(() => {
    const aw = provider.awareness
    const f = () =>
      setStates(
        [...aw.getStates().entries()].filter(([id, s]) => id !== aw.clientID && (s as PresenceState).user) as [
          number,
          PresenceState,
        ][],
      )
    f()
    aw.on('change', f)
    return () => aw.off('change', f)
  }, [provider])
  return states
}
