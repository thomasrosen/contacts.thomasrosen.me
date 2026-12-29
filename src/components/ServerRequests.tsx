import { useEffect, useState } from 'react'
import { ask, jsonBody } from '@/browser/page'
import { Check, Loader } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { tr } from '@/i18n'
import { onAllowed } from '@/model/servers'
import type { Allowed } from '@/server/allowed'
import { Notice } from './Notice'

/* Another server was connected with the one signed in to. Until somebody here says yes, it only fetches (src/server/allowed.ts). */

/** Who asked, and what was said. */
export function useAllowed(): [Allowed[], (a: Allowed, ok: boolean) => Promise<void>] {
  const [list, setList] = useState<Allowed[]>([])
  useEffect(() => {
    let on = true
    const look = () => void ask('/media/allowed').then(async (r) => r.ok && on && setList((await r.json()) as Allowed[]), () => {})
    look()
    const off = onAllowed(look), timer = setTimeout(look, 10_000)
    return () => {
      on = false
      off()
      clearTimeout(timer)
    }
  }, [])
  return [
    list,
    async ({ id, name, kind }, ok) => {
      const res = await ask('/media/allowed', jsonBody({ id, name, kind, ok }))
      if (!res.ok) throw new Error(tr('servers.unreachable'))
      setList((await res.json()) as Allowed[])
    },
  ]
}

/** Comes by itself, once for each start of the app. */
export function ServerRequests() {
  const [list, answer] = useAllowed(), [later, setLater] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const one = list.find((a) => a.ok === undefined && !later.includes(a.id))
  if (!one) return null
  const say = async (ok: boolean) => {
    setBusy(true)
    setError('')
    await answer(one, ok).catch((err: Error) => setError(err.message))
    setBusy(false)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && setLater([...later, one.id])}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{tr('servers.ask-title', { name: one.name })}</DialogTitle>
          <DialogDescription>{tr('servers.ask-about')}</DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">{tr('desktop.sync-final')}</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={() => void say(false)}>
            {tr('servers.ask-no')}
          </Button>
          <Button disabled={busy} onClick={() => void say(true)}>
            {busy ? <Loader className="animate-spin" /> : <Check />} {tr('servers.ask-yes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
