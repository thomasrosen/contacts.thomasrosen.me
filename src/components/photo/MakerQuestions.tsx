import { useState } from 'react'
import { create } from 'zustand'
import { GlassButton } from '@/components/glass/GlassButton'
import { Bell, Check, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { number, tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { answerMaker, askedMakers } from '@/model/media'
import { useAskedMakers } from '@/model/mediaMany'
import { bringMedia, mediaOf, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { resolveWho } from '@/model/ops'
import { docFacts, DocThumb } from '../doc/DocThumb'
import { Empty } from '../Empty'
import { appleGreen, Group } from '../Grouped'
import { RowText } from '../ListRow'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { showPhoto } from './open'
import { thingTitle } from './things'

/*
 * Whoever adds a photo has probably made it, but often enough it is from somebody else. So it is
 * only asked: here for all new ones, and in the info of each (PhotoPanel.tsx).
 */

const round = 'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors'
/** Whether it is right who is suggested: no, yes. */
export function MakerAnswer({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  return (
    <>
      <button className={cn(round, 'bg-muted text-muted-foreground hover:bg-foreground/10')} title={tr('makers.no')} aria-label={tr('makers.no')} onClick={() => onAnswer(false)}>
        <X className="size-4" />
      </button>
      <button className={cn(round, appleGreen)} title={tr('makers.yes')} aria-label={tr('makers.yes')} onClick={() => onAnswer(true)}>
        <Check className="size-4" />
      </button>
    </>
  )
}

const useOpen = create<{ open: boolean }>(() => ({ open: false }))

/** In the bar of the photos, only while something is asked. */
export function MakersButton({ className }: { className?: string }) {
  const ids = useAskedMakers(), { open } = useOpen()
  const title = tr('makers.open', { n: ids.length })
  return (
    <>
      {ids.length > 0 && (
        <GlassButton className={cn('h-(--ctl) min-w-(--ctl) gap-1.5 px-3 text-sm font-medium tabular-nums', className)} title={title} aria-label={title} onClick={() => useOpen.setState({ open: true })}>
          <Bell className="size-5" /> {number(ids.length)}
        </GlassButton>
      )}
      <SheetDialog open={open} onOpenChange={(o) => useOpen.setState({ open: o })} label={tr('makers.title')}>
        {open && <Questions ids={ids} />}
      </SheetDialog>
    </>
  )
}

const SHOWN = 50
function Questions({ ids }: { ids: string[] }) {
  const { user } = useApp(), [most, setMost] = useState(SHOWN), [asking, setAsking] = useState<'yes' | 'no'>('yes'), [sure, setSure] = useState(false)
  const close = () => useOpen.setState({ open: false })
  const answerAll = async (yes: boolean) => {
    setSure(false)
    // older ones are not in memory
    for (let i = 0; i < ids.length; i += 500) {
      const some = ids.slice(i, i + 500)
      await bringMedia(some)
      for (const id of some) {
        const m = mediaOf(id)
        if (m && askedMakers(m).length) patchMedia(id, answerMaker(m, user, yes))
      }
    }
  }
  const ask = (what: 'yes' | 'no') => (setAsking(what), setSure(true))
  const n = number(ids.length)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={close}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('makers.title')}
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-8">
        {ids.length > 1 && (
          <div className="mx-3 mb-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-10 rounded-full bg-background shadow-xs hover:bg-background/70 dark:bg-muted" onClick={() => ask('no')}>
              {tr('makers.all-no')}
            </Button>
            <Button className={cn('h-10 rounded-full', appleGreen)} onClick={() => ask('yes')}>
              {tr('makers.all-yes')}
            </Button>
          </div>
        )}
        {ids.length ? (
          <Group>
            {ids.slice(0, most).map((id) => (
              <Question key={id} id={id} onOpen={() => (close(), showPhoto(id, { list: ids }))} />
            ))}
          </Group>
        ) : (
          <Empty icon={Bell} title={tr('makers.none')} />
        )}
        {ids.length > most && (
          <div className="mx-3 grid">
            <Button variant="secondary" onClick={() => setMost(most + SHOWN)}>
              {tr('common.show-more')}
            </Button>
          </div>
        )}
      </div>
      <Dialog open={sure} onOpenChange={setSure}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{asking === 'yes' ? tr('makers.all-yes-title') : tr('makers.all-no-title')}</DialogTitle>
            <DialogDescription>{asking === 'yes' ? tr('makers.all-yes-about', { n }) : tr('makers.all-no-about', { n })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSure(false)}>
              {tr('common.cancel')}
            </Button>
            <Button onClick={() => void answerAll(asking === 'yes')}>{asking === 'yes' ? tr('makers.all-yes') : tr('makers.all-no')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Question({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { doc, user } = useApp()
  useMediaVersion()
  const m = mediaOf(id)
  // an older one comes in a moment
  if (!m) return <div className="h-18" />
  const names = [...new Set(askedMakers(m).map((x) => resolveWho(doc, x)))].map((x) => thingTitle(doc, x)).join(', ')
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onOpen}>
        <DocThumb m={m} className="size-14 shrink-0 rounded-lg" />
        <RowText title={tr('makers.ask', { name: names })} sub={[docFacts(m)[0], m.props.title || m.name].join(' · ')} />
      </button>
      <MakerAnswer onAnswer={(yes) => patchMedia(id, answerMaker(m, user, yes))} />
    </div>
  )
}
