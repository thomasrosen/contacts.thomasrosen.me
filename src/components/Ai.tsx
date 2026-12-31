import { tr } from '@/i18n'
import { Brain, Loader } from '@/components/icons'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { aiStatus, type AiStatus } from '@/model/ai'
import { askChatReady } from '@/model/chatReady'
import { factModel, installed, similarModel } from '@/model/aiLocal'
import { modelState, setModel, useModelHomes } from './ModelOffer'
import { HelpTitle } from './Help'

const Row = ({ name, note, children }: { name: string; note: string; children: ReactNode }) => (
  <div className="flex min-h-14 items-center gap-3 py-2 not-last:border-b">
    <div className="min-w-0 flex-1">
      <p className="font-medium">{name}</p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
    <div className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">{children}</div>
  </div>
)
const LABEL = { ready: tr('ai.ready'), limit: tr('ai.used-up-today'), none: tr('common.not-set-up'), off: tr('ai.apple-off') }

type RowModel = { name: string; note: string; state: 'off' | 'loading' | 'ready'; /** 0 to 1 */ part?: number; onLoad: () => void; onRemove: () => void; /** instead of the button to load it */ why?: ReactNode }
/** A model that is loaded and removed here. */
export const ModelRow = ({ name, note, state, part = 0, onLoad, onRemove, why }: RowModel) => (
  <Row name={name} note={note}>
    {state === 'ready' ? (
      <Button size="sm" variant="secondary" onClick={onRemove}>
        {tr('common.remove')}
      </Button>
    ) : state === 'loading' ? (
      <>
        <span className="tabular-nums">{Math.floor(part * 100)} %</span>
        <Button size="sm" variant="secondary" onClick={onRemove}>
          {tr('common.cancel')}
        </Button>
      </>
    ) : (
      (why ?? (
        <Button size="sm" onClick={onLoad}>
          {tr('common.load')}
        </Button>
      ))
    )}
  </Row>
)

export function LocalRow({ name, note, model, open }: { name: string; note: string; model: typeof factModel | typeof similarModel; open: boolean }) {
  const [possible, setPossible] = useState<boolean | null>(null)
  const local = model.use()
  useEffect(() => void (open && model.possible().then(setPossible)), [open, model])
  return (
    <ModelRow
      name={name}
      note={local.error ? tr('common.load-failed') : `${note} · ${fmtBytes(model.bytes)}`}
      state={local.state}
      part={local.part}
      onLoad={model.download}
      onRemove={() => void model.remove()}
      why={possible ? undefined : possible === false && (installed() ? tr('ai.needs-webgpu') : tr('ai.only-installed'))}
    />
  )
}

/** The models that can be loaded onto a computer at home; of those that write down what is said only one is there at a time. */
function HomeRows({ open }: { open: boolean }) {
  const homes = useModelHomes(open), [failed, setFailed] = useState('')
  const change = (url: string, id: string, what: Parameters<typeof setModel>[1]) => {
    setFailed('')
    setModel(url, what).catch(() => setFailed(url + id))
  }
  return homes.flatMap(({ url, name, models }) =>
    models.map((m) => (
      <ModelRow
        key={url + m.id}
        name={m.name}
        note={failed === url + m.id ? tr('common.load-failed') : m.state === 'failed' ? modelState(m) : `${tr('ai.speech-at', { name })} · ${fmtBytes(m.bytes)}`}
        state={m.state === 'none' || m.state === 'failed' ? 'off' : m.state}
        part={m.part}
        onLoad={() => change(url, m.id, { load: m.id })}
        onRemove={() => change(url, m.id, { remove: m.id })}
      />
    )),
  )
}

/** Which AIs there are and whether they can be used; those on this device are loaded and removed here. */
export function AiDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [status, setStatus] = useState<AiStatus | 'offline' | null>(null), [chat, setChat] = useState<boolean | null>(null)
  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    setStatus(null)
    setChat(null)
    void askChatReady(true).then((ready) => !stop.signal.aborted && setChat(ready))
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
          <HelpTitle id="apple">{tr('ai.title')}</HelpTitle>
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
          <Row name={tr('chat.title')} note={tr('ai.chat-hint')}>
            {status === 'offline' ? tr('common.offline') : chat === null ? <Loader className="size-4 animate-spin" /> : LABEL[chat ? 'ready' : 'none']}
          </Row>
          <LocalRow name={tr('ai.facts-here')} note={tr('ai.facts-here-hint')} model={factModel} open={open} />
          <LocalRow name={tr('ai.similar-here')} note={tr('ai.similar-here-hint')} model={similarModel} open={open} />
          <HomeRows open={open} />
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
