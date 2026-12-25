import { BrainCircuit, Loader2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { aiStatus, type AiStatus } from '@/model/ai'
import { closeOffer, downloadLocal, LOCAL_BYTES, localPossible, removeLocal, useAiLocal } from '@/model/aiLocal'

const Row = ({ name, note, children }: { name: string; note: string; children: ReactNode }) => (
  <div className="flex min-h-14 items-center gap-3 py-2 not-last:border-b">
    <div className="min-w-0 flex-1">
      <p className="font-medium">{name}</p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
    <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{children}</div>
  </div>
)
const LABEL = { ready: 'Bereit', limit: 'Heute aufgebraucht', none: 'Nicht eingerichtet' }

/** Which AIs there are and whether they can be used; the one on this device is loaded and removed here. */
export function AiDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [status, setStatus] = useState<AiStatus | 'offline' | null>(null)
  const [possible, setPossible] = useState(false)
  const local = useAiLocal()
  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    setStatus(null)
    aiStatus(stop.signal)
      .then(setStatus)
      .catch(() => !stop.signal.aborted && setStatus('offline'))
    void localPossible().then(setPossible)
    return () => stop.abort()
  }, [open])
  const online = (of: keyof AiStatus) => (status === null ? <Loader2 className="size-4 animate-spin" /> : status === 'offline' ? 'Offline' : LABEL[status[of]])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>KI</DialogTitle>
        </DialogHeader>
        <div>
          <Row name="Cloudflare" note="Kostenlos bis zur Tagesmenge">
            {online('cloudflare')}
          </Row>
          <Row name="Claude" note="Wenn Cloudflare nicht kann">
            {online('claude')}
          </Row>
          <Row name="Auf diesem Gerät" note={local.error ? 'Laden fehlgeschlagen' : `Ähnliches finden, auch offline · ${fmtBytes(LOCAL_BYTES)}`}>
            {local.state === 'ready' ? (
              <Button size="sm" variant="secondary" onClick={() => void removeLocal()}>
                Entfernen
              </Button>
            ) : local.state === 'loading' ? (
              <>
                <span className="tabular-nums">{Math.floor(local.part * 100)} %</span>
                <Button size="sm" variant="secondary" onClick={() => void removeLocal()}>
                  Abbrechen
                </Button>
              </>
            ) : possible ? (
              <Button size="sm" onClick={downloadLocal}>
                Laden
              </Button>
            ) : (
              'Nur in der installierten App'
            )}
          </Row>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Asked once, when something could use the model on this device. */
export function AiOffer() {
  const offer = useAiLocal((s) => s.offer)
  return (
    <Dialog open={offer} onOpenChange={(o) => !o && closeOffer()}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader className="items-center text-center">
          <BrainCircuit className="mb-1 size-10 text-primary" strokeWidth={1.5} />
          <DialogTitle>KI auf dieses Gerät laden?</DialogTitle>
          <DialogDescription>Ähnliches finden geht dann auch offline. {fmtBytes(LOCAL_BYTES)}.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={closeOffer}>
            Nicht laden
          </Button>
          <Button
            onClick={() => {
              closeOffer()
              downloadLocal()
            }}
          >
            Laden
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
