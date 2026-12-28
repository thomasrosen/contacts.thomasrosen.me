import { startTransition, useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { personColor } from '@/model/colors'
import { resolveWho, whoName } from '@/model/ops'
import type { BookProvider } from '@/browser/provider'

/**
 * Re-render when the document changes (local or remote); returns a number that changes with it.
 * - default: right away, for editors (a controlled input must show each typed letter at once)
 * - throttleMs: at most that often and as a low-priority update, for big views (list, graph),
 *   so typing elsewhere never waits for them
 * - debounceMs: only once changes have paused that long (views that may lag behind a bit)
 * - enabled: false stops listening (e.g. a closed dialog)
 */
export function useDocVersion(doc: Y.Doc, opts: { throttleMs?: number; debounceMs?: number; enabled?: boolean } = {}) {
  const { throttleMs = 0, debounceMs = 0, enabled = true } = opts
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const bump = () => setVersion((v) => v + 1)
    const f = debounceMs
      ? () => {
          // only once the changes have paused (e.g. typing stopped for a moment)
          clearTimeout(timer)
          timer = setTimeout(() => {
            timer = undefined
            startTransition(bump)
          }, debounceMs)
        }
      : throttleMs
      ? () => {
          if (timer) return
          timer = setTimeout(() => {
            timer = undefined
            startTransition(bump)
          }, throttleMs)
        }
      : bump
    doc.on('update', f)
    if (throttleMs || debounceMs) f() // catch up on changes made while not listening
    return () => {
      doc.off('update', f)
      clearTimeout(timer)
    }
  }, [doc, throttleMs, debounceMs, enabled])
  return version
}

export type PresenceState = {
  /**
   * id: the person this session belongs to. Older app versions only send `name`, which may itself be a
   * person id (when their copy wasn't synced yet), so receivers resolve both against their own document.
   */
  user?: { id?: string; name: string; color: string; colorLight?: string }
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
    else byId.set(id, { id, name: whoName(doc, id), color: personColor(id), sessions: [s] })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** Other people currently online (Yjs awareness, not persisted). */
export function usePresence(provider: BookProvider) {
  const [states, setStates] = useState<[number, PresenceState][]>([])
  useEffect(() => {
    const aw = provider.awareness
    // only who is online and what they look at: cursors and the field being edited change all the
    // time while people type, and must not re-render list and graph
    let signature = ''
    const f = () => {
      const next: [number, PresenceState][] = []
      for (const [id, s] of aw.getStates() as Map<number, PresenceState>)
        if (id !== aw.clientID && s.user) next.push([id, { user: s.user, focus: s.focus ?? null }])
      const sig = JSON.stringify(next)
      if (sig === signature) return
      signature = sig
      setStates(next)
    }
    f()
    aw.on('change', f)
    return () => aw.off('change', f)
  }, [provider])
  return states
}
