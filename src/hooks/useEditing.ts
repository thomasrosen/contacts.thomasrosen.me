import type * as Y from 'yjs'
import { useApp } from '@/context'
import { getThing } from '@/model/ops'
import { useUi } from '@/state/ui'

const fresh = new Map<string, boolean>()
/** Made by this user just now (asked once per thing, so it stays that way while it is filled in). */
function isFresh(doc: Y.Doc, user: string, id: string) {
  const known = fresh.get(id)
  if (known !== undefined) return known
  const t = getThing(doc, id)
  const is = !!t && t.get('createdBy') === user && Date.now() - Number(t.get('createdAt') ?? 0) < 10_000
  if (t) fresh.set(id, is)
  return is
}

/** Is the page of this person or organisation open for editing? Freshly made ones are, everything else is looked at first. */
export function useEditing(id: string) {
  const { doc, user } = useApp()
  const edit = useUi((u) => u.editThing)
  return edit === id || isFresh(doc, user, id)
}

export function setEditing(id: string, on: boolean) {
  fresh.set(id, false)
  useUi.getState().set({ editThing: on ? id : '' })
}
