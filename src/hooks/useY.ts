import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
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
  user?: { name: string; color: string }
  /** person or connection the user is looking at */
  focus?: string | null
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
