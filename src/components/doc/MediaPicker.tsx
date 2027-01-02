import { useDeferredValue, useMemo, useState } from 'react'
import { Images, Search, Upload, X } from '@/components/icons'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { docTitle, files } from '@/model/documents'
import { EMPTY_FILTER } from '@/model/filter'
import { docKind, hasPicture, isVideo } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { Empty } from '../Empty'
import { chooseFiles } from '../chooseFiles'
import { addFiles } from '../pickPhotos'
import { MediaCrop } from '../photo/MediaView'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'

/** So many are drawn at first, and with every time somebody comes to the end. */
const SOME = 90

/** Chooses something of the library to show in a text: a picture, video, recording or document. What is uploaded here is in the library like everything else. */
export function MediaPicker({ areas, onPick, onClose }: { /** where what is uploaded here goes: the areas of the text it is for */ areas?: string[]; onPick: (ids: string[]) => void; onClose: () => void }) {
  const { doc, user } = useApp()
  const [query, setQuery] = useState(''), asked = useDeferredValue(query), [most, setMost] = useState(SOME)
  const version = useMediaVersion(), texts = useMediaTexts()
  const list = useMemo(() => {
    // texts can be mentioned, there is nothing of them to show
    const all = files().filter((m) => docKind(m) !== 'text')
    return asked.trim() ? filteredMedia(doc, { ...EMPTY_FILTER, query: asked }, all) : all
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, asked, version, texts])
  const upload = async () => {
    const ids = await addFiles(await chooseFiles(), user, [], areas)
    if (ids.length) onPick(ids)
  }
  return (
    <SheetDialog open onOpenChange={(open) => !open && onClose()} label={tr('mediaPicker.title')}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.cancel')} onClick={onClose}>
              <X />
            </RoundButton>
          }
          title={tr('mediaPicker.title')}
          right={
            <RoundButton title={tr('common.upload')} onClick={() => void upload()}>
              <Upload />
            </RoundButton>
          }
        />
        <label className="mx-3 mb-3 flex h-11 shrink-0 items-center gap-2 rounded-full bg-background px-4 shadow-xs">
          <Search className="size-5 text-muted-foreground" />
          <input type="search" className="min-w-0 flex-1 bg-transparent text-base outline-none" placeholder={tr('common.search')} aria-label={tr('common.search')} value={query} onChange={(e) => (setQuery(e.target.value), setMost(SOME))} />
        </label>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6"
          onScroll={({ currentTarget: el }) => el.scrollTop + el.clientHeight > el.scrollHeight - 600 && most < list.length && setMost(most + SOME)}
        >
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {list.slice(0, most).map((m) => (
              <button key={m.id} className="relative aspect-square overflow-hidden rounded-xl transition active:scale-95" title={docTitle(m)} onClick={() => onPick([m.id])}>
                <MediaCrop m={m} size={140} className="size-full" />
                {(!hasPicture(m) || isVideo(m)) && <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2 pt-4 pb-1.5 text-xs font-medium text-white">{docTitle(m)}</span>}
              </button>
            ))}
          </div>
          {!list.length && <Empty icon={Images} title={tr('common.no-results')} />}
        </div>
      </div>
    </SheetDialog>
  )
}
