import { useState } from 'react'
import { create } from 'zustand'
import { GlassButton } from '@/components/glass/GlassButton'
import { Bell, Check, ChevronDown, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { number, tr } from '@/i18n'
import { monthText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import type { MakerGroup } from '@/model/makers'
import { useMakerGroups } from '@/model/makersHere'
import { answerMaker } from '@/model/media'
import { bringMedia, mediaOf, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { docFacts, DocThumb } from '../doc/DocThumb'
import { Empty } from '../Empty'
import { appleGreen, Group } from '../Grouped'
import { RowLine, RowText } from '../ListRow'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { showPhoto } from './open'
import { thingTitle } from './things'

/*
 * Who probably took a photo is learned from what is known of others (src/model/makers.ts), and only ever
 * asked: here for all of them, those of one camera together, and in the info of each (PhotoPanel.tsx).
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

/** Why somebody is suggested, in a few words. */
export const whyMaker = ({ why, cam, like }: Pick<MakerGroup, 'why' | 'cam' | 'like'>) =>
  why === 'added' ? tr('makers.why-added') : why === 'selfie' ? tr('makers.why-selfie') : why === 'look' ? tr('makers.why-look') : like ? tr('makers.why-camera', { camera: cam, n: like }) : tr('makers.why-selfies', { camera: cam })

const useOpen = create<{ open: boolean }>(() => ({ open: false }))

/** In the bar of the photos, only while something is asked. */
export function MakersButton({ className }: { className?: string }) {
  const { doc } = useApp(), groups = useMakerGroups(doc), { open } = useOpen()
  const title = tr('makers.open', { n: groups.length })
  return (
    <>
      {groups.length > 0 && (
        <GlassButton className={cn('h-(--ctl) min-w-(--ctl) gap-1.5 px-3 text-sm font-medium tabular-nums', className)} title={title} aria-label={title} onClick={() => useOpen.setState({ open: true })}>
          <Bell className="size-5" /> {number(groups.length)}
        </GlassButton>
      )}
      <SheetDialog open={open} onOpenChange={(o) => useOpen.setState({ open: o })} label={tr('makers.title')}>
        {open && <Questions groups={groups} />}
      </SheetDialog>
    </>
  )
}

const SHOWN = 50
/** `by`: who was suggested for them when it was asked; what is learned meanwhile changes nothing about it. */
type Answer = { yes: boolean; groups: MakerGroup[] }
function Questions({ groups }: { groups: MakerGroup[] }) {
  const { user } = useApp(), [most, setMost] = useState(SHOWN), [asking, setAsking] = useState<Answer>({ yes: true, groups: [] }), [sure, setSure] = useState(false)
  const close = () => useOpen.setState({ open: false })
  const answerAll = async ({ yes, groups }: Answer) => {
    setSure(false)
    // older ones are not in memory
    for (const { by, ids } of groups)
      for (let i = 0; i < ids.length; i += 500) {
        const some = ids.slice(i, i + 500)
        await bringMedia(some)
        for (const id of some) {
          const m = mediaOf(id)
          if (m && !m.props.madeBy?.length) patchMedia(id, answerMaker(m, user, yes, by))
        }
      }
  }
  const ask = (yes: boolean, groups: MakerGroup[]) => (setAsking({ yes, groups }), setSure(true))
  const n = number(asking.groups.reduce((sum, g) => sum + g.ids.length, 0))
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={close}>
            <X className="size-5" />
          </RoundButton>
        }
        title={tr('makers.title')}
        help="makers"
      />
      <div className="min-h-0 flex-1 overflow-y-auto pb-8">
        {(groups.length > 1 || groups[0]?.ids.length > 1) && (
          <div className="mx-3 mb-4 grid grid-cols-2 gap-2">
            <Button variant="secondary" className="h-10 rounded-full bg-background shadow-xs hover:bg-background/70 dark:bg-muted" onClick={() => ask(false, groups)}>
              {tr('makers.all-no')}
            </Button>
            <Button className={cn('h-10 rounded-full', appleGreen)} onClick={() => ask(true, groups)}>
              {tr('makers.all-yes')}
            </Button>
          </div>
        )}
        {groups.length ? (
          <Group>
            {groups.slice(0, most).map((g) => (
              <Together key={[g.by.join(' '), g.why, g.cam].join('|')} g={g} onAnswer={(yes) => (g.ids.length > 1 ? ask(yes, [g]) : void answerAll({ yes, groups: [g] }))} />
            ))}
          </Group>
        ) : (
          <Empty icon={Bell} title={tr('makers.none')} />
        )}
        {groups.length > most && (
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
            <DialogTitle>{asking.yes ? tr('makers.all-yes-title') : tr('makers.all-no-title')}</DialogTitle>
            <DialogDescription>{asking.yes ? tr('makers.all-yes-about', { n }) : tr('makers.all-no-about', { n })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSure(false)}>
              {tr('common.cancel')}
            </Button>
            <Button onClick={() => void answerAll(asking)}>{asking.yes ? tr('makers.all-yes') : tr('makers.all-no')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const useNames = (by: string[]) => {
  const { doc } = useApp()
  return by.map((x) => thingTitle(doc, x)).join(', ')
}
/** From when until when. */
function span(from: number, to: number) {
  const [a, b] = [from, to].map((t) => new Date(t))
  return a.getFullYear() !== b.getFullYear() ? `${a.getFullYear()}–${b.getFullYear()}` : a.getMonth() !== b.getMonth() ? String(a.getFullYear()) : monthText(a.getFullYear(), a.getMonth() + 1)
}

/** One question for all photos of a camera; a click shows each of them, to answer some of them alone. */
function Together({ g, onAnswer }: { g: MakerGroup; onAnswer: (yes: boolean) => void }) {
  const [open, setOpen] = useState(false), [most, setMost] = useState(SHOWN), names = useNames(g.by), first = g.ids[0]
  useMediaVersion()
  if (g.ids.length === 1) return <Question id={first} g={g} />
  const m = mediaOf(first)
  return (
    <div>
      <div className="flex items-center gap-3 px-3 py-2">
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          {m ? <DocThumb m={m} className="size-14 shrink-0 rounded-lg" /> : <span className="size-14 shrink-0 rounded-lg bg-muted" />}
          <RowText title={tr('makers.ask', { name: names })}>
            <RowLine wrap>{whyMaker(g)}</RowLine>
            <RowLine wrap>{[tr('makers.group', { n: g.ids.length }), span(g.from, g.to)].join(' · ')}</RowLine>
          </RowText>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
        <MakerAnswer onAnswer={onAnswer} />
      </div>
      {open && (
        <div className="divide-y border-t pl-4">
          {g.ids.slice(0, most).map((id) => (
            <Question key={id} id={id} g={g} />
          ))}
          {g.ids.length > most && (
            <button className="w-full px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted/50" onClick={() => setMost(most + SHOWN)}>
              {tr('common.show-more')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Question({ id, g }: { id: string; g: MakerGroup }) {
  const { user } = useApp(), names = useNames(g.by)
  useMediaVersion()
  const m = mediaOf(id)
  // an older one comes in a moment
  if (!m) return <div className="h-18" />
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => (useOpen.setState({ open: false }), showPhoto(id, { list: g.ids }))}>
        <DocThumb m={m} className="size-14 shrink-0 rounded-lg" />
        <RowText title={tr('makers.ask', { name: names })} sub={[docFacts(m)[0], m.props.title || m.name].join(' · ')} />
      </button>
      <MakerAnswer onAnswer={(yes) => patchMedia(id, answerMaker(m, user, yes, g.by))} />
    </div>
  )
}
