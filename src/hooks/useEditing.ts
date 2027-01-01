import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import { useApp, type Selection } from '@/context'
import { getThing } from '@/model/ops'
import { useUi } from '@/state/ui'

/** Inside a page of the big area: more room, and only looked at. What edits it stands in the panel. */
export const Wide = createContext(false)
export const useWide = () => useContext(Wide)

const fresh = new Map<string, boolean>()
/** Made by this user just now (asked once per thing, so it stays that way while it is filled in). */
export function isFresh(doc: Y.Doc, user: string, id: string) {
  const known = fresh.get(id)
  if (known !== undefined) return known
  const t = getThing(doc, id)
  const is = !!t && t.get('createdBy') === user && Date.now() - Number(t.get('createdAt') ?? 0) < 10_000
  if (t) fresh.set(id, is)
  return is
}

/** What of a page is looked at first and only edited when asked for: a person, an organisation, an event. */
export const editedId = (s: Selection | null | undefined) => (s?.kind === 'things' && s.ids.length === 1 ? s.ids[0] : s?.kind === 'event' ? s.id : '')

/** Is this the page in the big area? Then the panel is only there to edit it (next to a photo it is not). */
export const usePageIs = (id: string) => useUi((u) => pageIs(id, u))
export const pageIs = (id: string, u = useUi.getState()) => !!id && !u.openPhoto && editedId(u.page) === id

/** Is this person or organisation open for editing here? Freshly made ones are, everything else is looked at first. */
export function useEditing(id: string) {
  const { doc, user } = useApp()
  const edit = useUi((u) => u.editThing), wide = useWide(), big = usePageIs(id)
  return !wide && (big || edit === id || isFresh(doc, user, id))
}

/** Opens it for editing: in place, or in the panel next to its page. */
export function startEditing(id: string, wide: boolean) {
  fresh.set(id, false)
  const ui = useUi.getState()
  // on the phone all of the sheet: the keyboard takes half of the screen
  if (!wide) return ui.set({ editThing: id, sheetSnap: 'full' })
  const page = pageIs(id) ? ui.page! : { kind: 'things' as const, ids: [id] }
  // whatever else stands in the panel makes room
  if (ui.history.length) ui.navigate({ kind: 'none' })
  ui.set({ page, editThing: id })
  ui.navigate(page)
}

/** Done: it is only looked at again, and the panel that came for it goes. */
export function stopEditing(id: string) {
  fresh.set(id, false)
  if (pageIs(id)) useUi.getState().navigate({ kind: 'none' })
  else useUi.getState().set({ editThing: '' })
}
