import { lazy, Suspense, useState } from 'react'
import { Crop, Loader, Unlink, X } from '@/components/icons'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { isPicture, isSvg, type Media } from '@/model/media'
import { mayPatch, useMediaVersion } from '@/model/mediaStore'
import { setPaper, wholeOf } from '@/model/paper'
import { joinPapers, partPapers } from '@/model/paperTogether'
import { AddRow, Group } from '../Grouped'
import { ListRow, RowText } from '../ListRow'
import { switchPhoto } from './open'
import { AddDialog, Thumb } from './StackGroup'

const PaperEditor = lazy(() => import('./PaperEditor'))

/** What is known about a photo: the sheet of paper on it, or the way to cut one out; and the other photos of that sheet. */
export function PaperRows({ m }: { m: Media }) {
  const { user } = useApp(), [editing, setEditing] = useState(false), [adding, setAdding] = useState(false), [state, setState] = useState<'busy' | 'none' | 'failed'>(), { paper } = m.props
  useMediaVersion()
  const whole = wholeOf(m), photos = whole?.parts.map((p) => p.m) ?? [m]
  if (!isPicture(m) || isSvg(m) || m.deletedAt || !mayPatch(m)) return null
  const join = async (ids: string[]) => {
    setState('busy')
    const done = await joinPapers([m.id, ...ids], user).catch(() => undefined)
    setState(!done ? 'failed' : ids.every((id) => done.includes(id)) ? undefined : 'none')
  }
  return (
    <Group title={tr('common.document')} help="paper">
      {whole && (
        <div className="grid grid-cols-5 gap-1.5 p-3">
          {photos.map(({ id }) => (
            <Thumb key={id} id={id} on={id === m.id} onClick={() => id !== m.id && switchPhoto(id)} />
          ))}
        </div>
      )}
      <ListRow onClick={() => setEditing(true)}>
        <Crop className="size-4" />
        <span className="text-sm">{paper ? tr('paper.adjust') : tr('paper.cut-out')}</span>
      </ListRow>
      {whole && (
        <ListRow onClick={() => partPapers(m, user)}>
          <Unlink className="size-4" />
          <span className="text-sm">{tr('paper.part')}</span>
        </ListRow>
      )}
      {paper && (
        <ListRow onClick={() => setPaper(m, user, null)}>
          <X className="size-4" />
          <span className="text-sm">{tr('paper.none')}</span>
        </ListRow>
      )}
      {state === 'busy' ? (
        <div className="flex items-center gap-3 px-3 py-2.5 text-muted-foreground" role="status">
          <Loader className="size-4 animate-spin" />
          <RowText title={tr('paper.joining')} />
        </div>
      ) : (
        <AddRow label={tr('paper.add')} onClick={() => (setState(undefined), setAdding(true))} />
      )}
      {(state === 'none' || state === 'failed') && <p role="alert" className="px-3 pb-3 text-sm text-muted-foreground">{state === 'none' ? tr('paper.nothing-same') : tr('common.file-missing')}</p>}
      {adding && <AddDialog m={m} stack={photos} title={tr('paper.add')} help="paper" onPick={(ids) => void join(ids)} onClose={() => setAdding(false)} />}
      {editing && (
        <Suspense>
          <PaperEditor m={m} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </Group>
  )
}
