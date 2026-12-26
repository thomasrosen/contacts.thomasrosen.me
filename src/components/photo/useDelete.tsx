import { tr } from '@/i18n'
import { useState } from 'react'
import { useApp } from '@/context'
import { isPicture, isVideo, type Media } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { ConfirmDialog } from '../ConfirmDialog'

/** Moves an entry to the bin once that was confirmed; from there it comes back at once. `then`: after it was moved. */
export function useDelete(m: Media, then?: () => void) {
  const { user } = useApp()
  const [asking, setAsking] = useState(false)
  const move = () => {
    patchMedia(m.id, { by: user, deleted: !m.deletedAt })
    then?.()
  }
  const what = isPicture(m) ? tr('common.photo') : isVideo(m) ? tr('common.video') : tr('common.file')
  return {
    remove: () => (m.deletedAt ? move() : setAsking(true)),
    asking: <ConfirmDialog open={asking} title={tr('photoDelete.confirm', { what })} text={tr('photoDelete.goes-to-trash')} action={tr('common.delete')} onConfirm={move} onClose={() => setAsking(false)} />,
  }
}
