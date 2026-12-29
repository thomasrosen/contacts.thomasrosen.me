import { useEffect, useState } from 'react'
import { hasAccount, isLocal, mainIsHere, useDesktop } from '@/model/desktop'
import { mainServer, nearby } from '@/model/servers'

/** Where iPhones and AI programs reach the address book. */
export type Outside = {
  url: string
  /** a server of one's own, not the cloud */
  own?: boolean
  /** without https, for programs on that computer: they don't know its certificate */
  plain?: string
  /** other devices can't reach it */
  onlyHere?: boolean
  /** there is none yet, so nobody gets in */
  noAccount?: boolean
}

/** That is the cloud, or the server that is signed in to if the address book is only there (src/archive/web.ts). */
export function useOutside(on = true): Outside {
  const state = useDesktop(), here = !!state && isLocal(state) && mainIsHere(), { url } = mainServer()
  const [leads, setLeads] = useState(false)
  useEffect(() => {
    if (!on || !url || here) return
    let over = false
    void fetch(`${url}/api/who`, nearby(url)).then((r) => r.json() as Promise<{ leads?: boolean }>).then((r) => over || setLeads(!!r.leads), () => {})
    return () => void (over = true)
  }, [on, url, here])
  if (here) {
    const { port, addresses = [] } = state.report!, plain = `http://localhost:${port}`
    const network = addresses.find((a) => !new URL(a).hostname.includes('localhost'))
    return { url: network ?? plain, own: true, plain, onlyHere: !network, noAccount: !hasAccount(state.report) }
  }
  return leads ? { url, own: true, onlyHere: new URL(url).hostname === 'localhost' } : { url: location.origin }
}
