import { tr } from '@/i18n'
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
const LABEL = { ready: tr('ai.ready'), limit: tr('ai.used-up-today'), none: tr('common.not-set-up'), license: tr('ai.apple-license') }

export function LocalRow({ name, note, model, open }: { name: string; note: string; model: typeof factModel | typeof similarModel; open: boolean }) {
  const [possible, setPossible] = useState<boolean | null>(null)
  const local = model.use()
  useEffect(() => void (open && model.possible().then(setPossible)), [open, model])
  return (
    <Row name={name} note={local.error ? tr('common.load-failed') : `${note} · ${fmtBytes(model.bytes)}`}>
      {local.state === 'ready' ? (
        <Button size="sm" variant="secondary" onClick={() => void model.remove()}>
          {tr('common.remove')}
        </Button>
      ) : local.state === 'loading' ? (
        <>
          <span className="tabular-nums">{Math.floor(local.part * 100)} %</span>
          <Button size="sm" variant="secondary" onClick={() => void model.remove()}>
            {tr('common.cancel')}
          </Button>
        </>
      ) : possible ? (
        <Button size="sm" onClick={model.download}>
          {tr('common.load')}
        </Button>
      ) : (
        possible === false && (installed() ? tr('ai.needs-webgpu') : tr('ai.only-installed'))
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
  const online = (of: keyof AiStatus) => (status === null ? <Loader className="size-4 animate-spin" /> : status === 'offline' ? tr('common.offline') : LABEL[status[of]])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr('ai.title')}</DialogTitle>
        </DialogHeader>
        <div>
          <Row name={tr('ai.apple')} note={tr('ai.apple-hint')}>
            {online('apple')}
          </Row>
          <Row name={tr('ai.cloudflare')} note={tr('ai.cloudflare-hint')}>
            {online('cloudflare')}
          </Row>
          <Row name={tr('ai.claude')} note={tr('ai.claude-hint')}>
            {online('claude')}
          </Row>
          <LocalRow name={tr('ai.facts-here')} note={tr('ai.facts-here-hint')} model={factModel} open={open} />
          <LocalRow name={tr('ai.similar-here')} note={tr('ai.similar-here-hint')} model={similarModel} open={open} />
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
          <DialogTitle>{tr('ai.load-title')}</DialogTitle>
          <DialogDescription>{tr('ai.load-about', { bytes: fmtBytes(similarModel.bytes) })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={similarModel.refuse}>
            {tr('common.do-not-load')}
          </Button>
          <Button
            onClick={() => {
              similarModel.refuse()
              similarModel.download()
            }}
          >
            {tr('common.load')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
