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
  const what = isPicture(m) && !m.props.doc ? 'Foto' : isVideo(m) ? 'Video' : 'Datei'
  return {
    remove: () => (m.deletedAt ? move() : setAsking(true)),
    asking: <ConfirmDialog open={asking} title={`${what} löschen?`} text="Kommt in den Papierkorb." action="Löschen" onConfirm={move} onClose={() => setAsking(false)} />,
  }
}
