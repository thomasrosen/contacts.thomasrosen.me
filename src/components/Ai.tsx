import { Brain, Loader } from '@/components/icons'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { aiStatus, type AiStatus } from '@/model/ai'
import { factModel, installed, similarModel } from '@/model/aiLocal'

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

export function LocalRow({ name, note, model, open }: { name: string; note: string; model: typeof factModel | typeof similarModel; open: boolean }) {
  const [possible, setPossible] = useState<boolean | null>(null)
  const local = model.use()
  useEffect(() => void (open && model.possible().then(setPossible)), [open, model])
  return (
    <Row name={name} note={local.error ? 'Laden fehlgeschlagen' : `${note} · ${fmtBytes(model.bytes)}`}>
      {local.state === 'ready' ? (
        <Button size="sm" variant="secondary" onClick={() => void model.remove()}>
          Entfernen
        </Button>
      ) : local.state === 'loading' ? (
        <>
          <span className="tabular-nums">{Math.floor(local.part * 100)} %</span>
          <Button size="sm" variant="secondary" onClick={() => void model.remove()}>
            Abbrechen
          </Button>
        </>
      ) : possible ? (
        <Button size="sm" onClick={model.download}>
          Laden
        </Button>
      ) : (
        possible === false && (installed() ? 'Braucht WebGPU' : 'Nur in der installierten App')
      )}
    </Row>
  )
}

/** Which AIs there are and whether they can be used; those on this device are loaded and removed here. */
export function AiDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [status, setStatus] = useState<AiStatus | 'offline' | null>(null)
  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    setStatus(null)
    aiStatus(stop.signal)
      .then(setStatus)
      .catch(() => !stop.signal.aborted && setStatus('offline'))
    return () => stop.abort()
  }, [open])
  const online = (of: keyof AiStatus) => (status === null ? <Loader className="size-4 animate-spin" /> : status === 'offline' ? 'Offline' : LABEL[status[of]])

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
          <LocalRow name="Fakten auf diesem Gerät" note="Statt Cloudflare und Claude" model={factModel} open={open} />
          <LocalRow name="Ähnliches auf diesem Gerät" note="Auch offline" model={similarModel} open={open} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Asked once, when something could use the model on this device. */
export function AiOffer() {
  const offer = similarModel.use((s) => s.offer)
  return (
    <Dialog open={offer} onOpenChange={(o) => !o && similarModel.refuse()}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader className="items-center text-center">
          <Brain className="mb-1 size-10 text-primary" />
          <DialogTitle>KI auf dieses Gerät laden?</DialogTitle>
          <DialogDescription>Ähnliches finden geht dann auch offline. {fmtBytes(similarModel.bytes)}.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={similarModel.refuse}>
            Nicht laden
          </Button>
          <Button
            onClick={() => {
              similarModel.refuse()
              similarModel.download()
            }}
          >
            Laden
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
