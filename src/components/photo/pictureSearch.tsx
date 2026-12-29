import { tr } from '@/i18n'
import type { DragEvent } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import type * as Y from 'yjs'
import { EMPTY_FILTER, pictureIn, withPicture, type Filter } from '@/model/filter'
import { lookFor, readFileOf, readPicture } from '@/model/likeThis'
import { mediaOf } from '@/model/mediaStore'
import type { Token } from '@/model/token'
import { useUi } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { MediaCrop } from './MediaView'

/* Looking for photos with a picture (likeThis.ts): from the open photo, a file dropped into the search or one that is chosen. */

/** A file is being looked at; why it could not be. */
export const useReading = create<{ busy: boolean; fault: string }>(() => ({ busy: false, fault: '' }))

/** Shows them in the photos view; `filter`: what else is searched for. */
const show = (picture: Token[], filter: Filter) => useUi.getState().go({ view: 'photos', photoPage: 'all', filter: withPicture({ ...filter, query: '' }, picture) })
export function showLike(id: string, k: 'like' | 'stack') {
  show(lookFor(id, k), { ...EMPTY_FILTER, sort: useUi.getState().filter.sort })
}
/** Looks at a file, without adding it. */
export async function searchWithFile(doc: Y.Doc, file: File, filter: Filter) {
  if (useReading.getState().busy) return
  useReading.setState({ busy: true, fault: '' })
  const picture = await readPicture(doc, file).catch((err) => (console.error('picture', err), undefined))
  useReading.setState({ busy: false, fault: picture ? '' : tr('pictureSearch.unreadable') })
  if (picture) show(picture, filter)
}
export function chooseFile(doc: Y.Doc, filter: Filter) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*,.dng,.cr2,.cr3,.nef,.arw,.raf,.orf,.rw2'
  input.onchange = () => input.files?.[0] && void searchWithFile(doc, input.files[0], filter)
  input.click()
}

/** The field takes a picture that is dropped on it. */
export function usePictureDrop(zone: string) {
  const { doc, filter } = useApp(), over = useDragOver(zone)
  const onDrag = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, 'image')
  }
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer)) return
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    if (e.dataTransfer.files[0]) void searchWithFile(doc, e.dataTransfer.files[0], filter)
  }
  return { over: !!over, onDragEnter: onDrag, onDragOver: onDrag, onDrop }
}

/** The picture that is looked for, small. */
export function PictureIcon({ id, size }: { id: string; size: number }) {
  const file = readFileOf(id), m = mediaOf(id)
  return <span className="block shrink-0 overflow-hidden rounded-md" style={{ width: size, height: size }}>{file ? <img src={file.src} alt="" className="size-full object-cover" /> : m ? <MediaCrop m={m} size={size} className="size-full" /> : null}</span>
}

/** Everything that is similar, or only its stack. */
export function LikeChoice() {
  const { filter, setFilter } = useApp(), token = pictureIn(filter)
  if (!token) return null
  return (
    <Segmented
      glass
      fit
      label={tr('pictureSearch.which')}
      value={token.k as 'like' | 'stack'}
      options={[
        { value: 'like', label: tr('filter.similar') },
        { value: 'stack', label: tr('filter.stack') },
      ]}
      onChange={(k) => setFilter({ ...filter, tokens: filter.tokens.map((t) => (t === token ? { ...t, k } : t)) })}
    />
  )
}
