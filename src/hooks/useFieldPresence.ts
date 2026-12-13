import { type FocusEvent, useSyncExternalStore } from 'react'
import type { Awareness } from 'y-protocols/awareness'
import { useApp } from '@/context'
import type { PresenceState } from './useY'

/**
 * Which field others are in right now. Every session puts the id of the field it edits into its
 * awareness state (`field`); live only, nothing is stored. One listener per awareness, and a field
 * row only re-renders when the people in its own field change (not on every cursor move).
 */
export type FieldPresence = { id: string; name: string; color: string }
type State = PresenceState & { field?: string | null }

const EMPTY: FieldPresence[] = []

class Store {
  byField = new Map<string, FieldPresence[]>()
  signatures = new Map<string, string>()
  listeners = new Set<() => void>()
  aw: Awareness
  constructor(aw: Awareness) {
    this.aw = aw
    aw.on('change', () => this.update())
    this.update()
  }
  update() {
    const next = new Map<string, FieldPresence[]>()
    for (const [client, s] of this.aw.getStates() as Map<number, State>) {
      if (client === this.aw.clientID || !s.field || !s.user) continue
      const id = s.user.id || s.user.name
      const list = next.get(s.field) ?? []
      if (!list.some((p) => p.id === id)) list.push({ id, name: s.user.name, color: s.user.color })
      next.set(s.field, list)
    }
    let changed = false
    const signatures = new Map<string, string>()
    const byField = new Map<string, FieldPresence[]>()
    for (const [field, list] of next) {
      const sig = list.map((p) => `${p.id}|${p.name}|${p.color}`).join(',')
      signatures.set(field, sig)
      if (this.signatures.get(field) === sig) byField.set(field, this.byField.get(field)!)
      else {
        byField.set(field, list)
        changed = true
      }
    }
    if (this.signatures.size !== signatures.size) changed = true
    this.byField = byField
    this.signatures = signatures
    if (changed) for (const l of this.listeners) l()
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
}

const stores = new WeakMap<Awareness, Store>()
const storeOf = (aw: Awareness) => {
  let s = stores.get(aw)
  if (!s) stores.set(aw, (s = new Store(aw)))
  return s
}

/** others (one entry per person) currently editing this field */
export function useFieldPresence(aw: Awareness, field: string | undefined): FieldPresence[] {
  const store = storeOf(aw)
  return useSyncExternalStore(store.subscribe, () => (field && store.byField.get(field)) || EMPTY)
}

/** tell the others which field this session is editing (null: none) */
export function enterField(aw: Awareness, field: string) {
  if (aw.getLocalState() && aw.getLocalState()!.field !== field) aw.setLocalStateField('field', field)
}
export function leaveField(aw: Awareness, field: string) {
  if (aw.getLocalState()?.field === field) aw.setLocalStateField('field', null)
}

/** Focus handlers for a field row: tells the others that this session is editing the field. */
export function useFieldFocus(field: string | undefined) {
  const { provider } = useApp()
  if (!field) return {}
  return {
    onFocus: () => enterField(provider.awareness, field),
    onBlur: (e: FocusEvent) => {
      // moving between inputs of the same row (value, label, comment) stays in the field
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leaveField(provider.awareness, field)
    },
  }
}
