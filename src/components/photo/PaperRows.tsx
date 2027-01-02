import { lazy, Suspense, useState } from 'react'
import { Crop, X } from '@/components/icons'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { isPicture, isSvg, type Media } from '@/model/media'
import { mayPatch } from '@/model/mediaStore'
import { setPaper } from '@/model/paper'
import { Group } from '../Grouped'
import { ListRow } from '../ListRow'

const PaperEditor = lazy(() => import('./PaperEditor'))

/** What is known about a photo: the sheet of paper on it, or the way to cut one out. */
export function PaperRows({ m }: { m: Media }) {
  const { user } = useApp(), [editing, setEditing] = useState(false), { paper } = m.props
  if (!isPicture(m) || isSvg(m) || m.deletedAt || !mayPatch(m)) return null
  return (
    <Group title={tr('common.document')} help="paper">
      <ListRow onClick={() => setEditing(true)}>
        <Crop className="size-4" />
        <span className="text-sm">{paper ? tr('paper.adjust') : tr('paper.cut-out')}</span>
      </ListRow>
      {paper && (
        <ListRow onClick={() => setPaper(m, user, null)}>
          <X className="size-4" />
          <span className="text-sm">{tr('paper.none')}</span>
        </ListRow>
      )}
      {editing && (
        <Suspense>
          <PaperEditor m={m} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </Group>
  )
}
