import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import type { BookProvider } from '@/browser/provider'
import type { Accounts } from '@/model/account'
import { bringLate, filesToGo, lateWays } from '@/model/areas/all'
import { ownArea } from '@/model/areas/files'
import { ensureOwnArea } from '@/model/areas/list'
import { ownAreaId } from '@/model/areas/scope'
import { library, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { areaIds, viewAs } from '@/model/areas/rights'
import { workIn, workingAreas } from '@/model/areas/route'
import type { Refusal } from '@/model/areas/takeOut'
import { askMain } from '@/model/door'

/*
 * What the page knows of the areas beyond the document: who looks at it (so that the app offers what they
 * may do, and every change goes under their name), where new entries go, and what was not taken.
 */

const ADMIN = 'areas.admin', WORK = 'areas.working', OWN = 'areas.own'

/** Whose account is signed in here, as the server said it last. Nobody: there is none (the app on the server's own computer). */
const useAccount = create<{ own?: string }>(() => ({ own: localStorage.getItem(OWN) || undefined }))
/**
 * Whom the API keys made here belong to: the account, also while a super admin looks at the app as somebody
 * else. A key is only ever sent to its own account.
 */
export const useKeyOwner = (user: string) => useAccount((s) => s.own) || user

/**
 * Says who uses the app before anything is written. Whether they manage the whole address book is what the
 * server says, remembered for when it can't be asked. Whoever moderates no area gets one of their own, once
 * the server has said who is in which.
 * Returns the person the session belongs to if that is somebody else: only as them anything arrives.
 */
export function useViewer(doc: Y.Doc, user: string, provider: BookProvider): string | undefined {
  const [who, setWho] = useState(() => ({ admin: !!user && localStorage.getItem(ADMIN) === user, known: false, own: undefined as string | undefined }))
  useEffect(() => {
    if (!user) return
    let on = true
    const look = async () => {
      const res = await askMain('/api/accounts').catch(() => undefined)
      if (!on || !res?.ok) return
      // nobody has an account: whoever is here may everything
      const data = (await res.json()) as Accounts, admin = data.admin || data.first
      if (admin) localStorage.setItem(ADMIN, user)
      else localStorage.removeItem(ADMIN)
      if (data.own) localStorage.setItem(OWN, data.own)
      else localStorage.removeItem(OWN)
      useAccount.setState({ own: data.own })
      setWho({ admin, known: true, own: data.own })
    }
    void look()
    addEventListener('online', look)
    return () => {
      on = false
      removeEventListener('online', look)
    }
  }, [user])
  // while showing, not after it: what is shown may write in its own effects, which run first. Said again, it changes nothing
  viewAs(doc, user ? { user, admin: who.admin } : undefined)
  workIn(doc, kept())
  useEffect(() => {
    if (!user || !who.known || who.admin) return
    const go = () => void (provider.synced && ensureOwnArea(doc, user))
    go()
    provider.on('sync', go)
    return () => provider.off('sync', go)
  }, [doc, provider, user, who.known, who.admin])
  // what a device wrote into an area it did not know was deleted goes after the rest, a moment after it arrives
  useEffect(() => {
    if (!user || !who.known) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      timer = undefined
      if (!provider.synced) return
      const { live, trash, comments } = library()
      for (const [from, to] of lateWays(doc)) for (const [m, areas] of filesToGo(doc, [...live, ...trash, ...comments], 'move', from, to)) patchMedia(m.id, { by: user, areas }, true)
      bringLate(doc, user)
    }
    const soon = () => void (timer ??= setTimeout(go, 3000))
    soon()
    provider.on('sync', soon)
    doc.on('update', soon)
    return () => {
      clearTimeout(timer)
      provider.off('sync', soon)
      doc.off('update', soon)
    }
  }, [doc, provider, user, who.known])
  // a server may have put files into somebody's own area before there is one (what turns up in the folder of an
  // archive goes there): it is made as soon as such a file is seen, so that it has a name and can be chosen
  const media = useMediaVersion()
  useEffect(() => {
    const own = user && who.known ? ownAreaId(user) : undefined
    if (!own || !provider.synced || areaIds(doc).includes(own) || !library().live.some((m) => m.props.areas?.includes(own))) return
    ownArea(doc, user)
  }, [doc, provider, user, who.known, media])
  return who.known && !who.admin && who.own && who.own !== user ? who.own : undefined
}

/** One id in a line: what an older version kept was a single one. */
const kept = () => localStorage.getItem(WORK)?.split('\n').filter(Boolean)
/** Where what is new goes on this device, and choosing it: one area or several. None: wherever they are at home. */
export function chooseWorking(doc: Y.Doc, areas: string[]) {
  if (areas.length) localStorage.setItem(WORK, areas.join('\n'))
  else localStorage.removeItem(WORK)
  workIn(doc, areas)
  useWorking.setState({ n: useWorking.getState().n + 1 })
}
/** Counts the choices, so that what shows them is drawn again. */
export const useWorking = create<{ n: number }>(() => ({ n: 0 }))
export const working = (doc: Y.Doc) => workingAreas(doc)

/** What was not done or not taken, shown until it is read (AreaNotes). */
/** `failed`: something of it did not arrive, for want of a connection. */
export type Note = 'refused' | 'failed' | Refusal
export const useSaid = create<{ note?: Note }>(() => ({}))
export const sayNote = (note: Note | undefined) => useSaid.setState({ note })
