import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import type { BookProvider } from '@/browser/provider'
import type { Accounts } from '@/model/account'
import { ensureOwnArea } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { workIn, workingArea } from '@/model/areas/route'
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
  workIn(doc, localStorage.getItem(WORK) || undefined)
  useEffect(() => {
    if (!user || !who.known || who.admin) return
    const go = () => void (provider.synced && ensureOwnArea(doc, user))
    go()
    provider.on('sync', go)
    return () => provider.off('sync', go)
  }, [doc, provider, user, who.known, who.admin])
  return who.known && !who.admin && who.own && who.own !== user ? who.own : undefined
}

/** Where new entries go on this device, and choosing it. undefined: wherever they are at home. */
export function chooseWorking(doc: Y.Doc, area: string | undefined) {
  if (area) localStorage.setItem(WORK, area)
  else localStorage.removeItem(WORK)
  workIn(doc, area)
}
export const working = (doc: Y.Doc) => workingArea(doc)

/** What was not done or not taken, shown until it is read (AreaNotes). */
export const useSaid = create<{ note?: 'refused' | Refusal }>(() => ({}))
export const sayNote = (note: 'refused' | Refusal | undefined) => useSaid.setState({ note })
