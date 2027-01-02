import { tr } from '@/i18n'
import { Check, Plus, ScanSearch, Stacks, X } from '@/components/icons'
import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { hasPicture, isDocument, isPicture, sortTime, type Media } from '@/model/media'
import { useFound } from '@/model/mediaMany'
import { useLikes } from '@/model/likeThis'
import { library, mediaOf, patchMedia, useMediaVersion } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { fold, useStacks } from '@/model/stacked'
import { whenWords } from './format'
import { canStack, dateHint, datePatch, joinPatches, partPatches } from '@/model/stacks'
import type { DateHint } from '@/model/stacks'
import type { MediaPatch } from '@/model/media'
import { AddRow, Group } from '../Grouped'
import { ListRow, RowText } from '../ListRow'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { MediaCrop } from './MediaView'
import { showPhoto, switchPhoto } from './open'
import { showLike } from './pictureSearch'

const NONE: string[] = []
const save = (list: [string, MediaPatch][]) => list.forEach(([id, change]) => patchMedia(id, change))
const grid = 'grid grid-cols-5 gap-1.5 p-3'

export function Thumb({ id, on, onClick, n }: { id: string; /** the open one */ on?: boolean; onClick: (e: React.MouseEvent<HTMLElement>) => void; /** so many lie on one stack */ n?: number }) {
  const m = mediaOf(id)
  return (
    <button data-pick={filePick(id)} className={cn('relative aspect-square rounded-lg transition active:scale-95', on ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : 'hover:brightness-95', !m && 'bg-foreground/5')} title={m?.props.title || tr('common.photo-open')} aria-current={on} onClick={onClick}>
      {m && <MediaCrop m={m} size={90} className="size-full rounded-lg" />}
      {!!n && n > 1 && <span className="map-count">{n}</span>}
    </button>
  )
}

/** On top of what is known about a photo: the others of its stack, to switch to. */
export function StackGroup({ m }: { m: Media }) {
  const { doc, user } = useApp(), can = canStack(m), media = useMediaVersion()
  const stack = useStacks(doc, can).get(m.id) ?? NONE
  const [adding, setAdding] = useState(false)
  const all = useMemo(
    () => stack.flatMap((id) => mediaOf(id) ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stack, media],
  )
  const hint = useMemo(() => dateHint(m, all), [m, all])
  if (stack.length < 2) return null
  return (
    <Group>
      <div className={grid}>
        {stack.map((id) => (
          <Thumb key={id} id={id} on={id === m.id} onClick={() => id !== m.id && switchPhoto(id)} />
        ))}
      </div>
      {hint && <BetterDate m={m} hint={hint} onShow={() => switchPhoto(hint.photo.id)} />}
      <ListRow onClick={() => showLike(m.id, 'stack')}>
        <Stacks className="size-4.5 text-muted-foreground" />
        <RowText title={tr('stack.show-all')} />
      </ListRow>
      <ListRow onClick={() => save(partPatches(user, m, all))}>
        <X className="size-4.5 text-muted-foreground" />
        <RowText title={tr('stack.part')} />
      </ListRow>
      <AddRow label={tr('stack.add')} onClick={() => setAdding(true)} />
      {adding && <AddDialog m={m} stack={all} onClose={() => setAdding(false)} />}
    </Group>
  )
}
/** Another photo of the stack knows better when this one was taken: to take over, or not. */
export function BetterDate({ m, hint, onShow, onDone }: { m: Media; hint: DateHint; onShow: () => void; onDone?: () => void }) {
  const { user } = useApp()
  const say = (change: MediaPatch) => {
    patchMedia(m.id, change)
    onDone?.()
  }
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <button className="shrink-0" title={tr('photoPanel.show-photo')} onClick={onShow}>
        <MediaCrop m={hint.photo} size={44} className="size-11 rounded-lg" />
      </button>
      <RowText title={whenWords(hint.date, [])} sub={tr('stack.other-date')} />
      <button className={cn(round, 'text-muted-foreground hover:bg-muted')} title={tr('stack.date-keep')} aria-label={tr('stack.date-keep')} onClick={() => say({ by: user, props: { notWhen: [...(m.props.notWhen ?? []), hint.photo.id] } })}>
        <X className="size-4.5" />
      </button>
      <button className={cn(round, 'bg-blue-600 text-white')} title={tr('stack.date-use')} aria-label={tr('stack.date-use')} onClick={() => say(datePatch(user, m, hint))}>
        <Check className="size-4.5" />
      </button>
    </div>
  )
}
const round = 'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors'

/** So many are shown below a photo, others only when asked for. */
const FEW = 12

/** At the very end of what is known about a photo: those most like it. */
export function SimilarGroup({ m }: { m: Media }) {
  const { doc } = useApp(), can = hasPicture(m) && !isDocument(m) && !m.deletedAt
  useMediaVersion()
  const by = useStacks(doc, can), likes = useLikes(can ? { id: m.id } : null), [adding, setAdding] = useState(false)
  const { list, stacks } = useMemo(() => {
    const own = by.get(m.id) ?? [m.id]
    return fold((likes?.similar ?? []).filter((id) => !own.includes(id)).map((id) => ({ id })), by)
  }, [likes, by, m.id])
  if (!can || !list.length) return null
  const alone = isPicture(m) && !by.has(m.id)
  return (
    <Group help="stacks" title={tr('filter.similar')}>
      <div className={cn(grid, 'grid-cols-4')}>
        {list.slice(0, FEW).map(({ id }) => (
          <Thumb key={id} id={id} n={stacks.get(id)?.length} onClick={(e) => showPhoto(id, { from: e.currentTarget, list: list.map((x) => x.id) })} />
        ))}
      </div>
      <ListRow onClick={() => showLike(m.id, 'like')}>
        <ScanSearch className="size-4.5 text-muted-foreground" />
        <RowText title={tr('stack.similar-all')} />
      </ListRow>
      {alone && <AddRow label={tr('stack.add')} onClick={() => setAdding(true)} />}
      {adding && <AddDialog m={m} stack={[m]} onClose={() => setAdding(false)} />}
    </Group>
  )
}

const DAY = 86_400_000, MANY = 120
/** Which photos belong to it too, whatever they look like: those most like it, then those taken around the same time. Without `onPick` they come on its stack. */
export function AddDialog({ m, stack, title = tr('stack.add'), help = 'stacks', onPick, onClose }: { m: Media; /** there already */ stack: Media[]; title?: string; help?: string; onPick?: (ids: string[]) => void; onClose: () => void }) {
  const { user } = useApp(), likes = useLikes({ id: m.id })
  useMediaVersion()
  const [chosen, setChosen] = useState<string[]>([])
  const at = sortTime(m), near = useFound({ from: at - DAY, to: at + DAY, dated: true })
  // all are in memory
  const here = library().live.filter((x) => canStack(x) && Math.abs(sortTime(x) - at) < DAY).map((x) => x.id)
  const list = [...new Set([...(likes?.similar ?? []).slice(0, MANY), ...(near ?? here).slice(0, MANY)])].filter((id) => !stack.some((x) => x.id === id))
  return (
    <SheetDialog open onOpenChange={(o) => !o && onClose()} label={title}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.cancel')} onClick={onClose}>
              <X className="size-5" />
            </RoundButton>
          }
          title={title}
          help={help}
          right={
            <RoundButton
              green
              title={tr('common.done')}
              onClick={() => {
                const picked = chosen.flatMap((id) => mediaOf(id) ?? [])
                if (picked.length && onPick) onPick(chosen)
                else if (picked.length) save(joinPatches(user, [m, ...picked], stack))
                onClose()
              }}
            >
              {chosen.length ? <Check className="size-5" /> : <Plus className="size-5" />}
            </RoundButton>
          }
        />
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-4 gap-2 overflow-y-auto px-4 pt-1 pb-8">
          {list.map((id) => (
            <Thumb key={id} id={id} on={chosen.includes(id)} onClick={() => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))} />
          ))}
        </div>
      </div>
    </SheetDialog>
  )
}
