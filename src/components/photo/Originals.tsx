import { tr } from '@/i18n'
import { Download, Trash } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { stampText } from '@/i18n/when'
import { addComment } from '@/model/comments'
import { dropPatch, MAIN, nameWorth, originalsIn, spare, type Original } from '@/model/copies'
import type { Media } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { downloadUrl } from '@/model/mediaPictures'
import { whoName } from '@/model/ops'
import { SwitchRow } from '../calendar/setting-row'
import { Group, useReadOnly } from '../Grouped'
import { IconButton } from '../IconButton'
import { RowText } from '../ListRow'
import { useNames } from '../Servers'
import { fromHere } from './share'

/** The files an entry was added as, all the same to the last byte: each can be loaded, and deleted as long as another one stays. */
export function OriginalRows({ m }: { m: Media }) {
  const { doc } = useApp(), read = useReadOnly(), all = originalsIn(m), least = spare(m), names = useNames(all.some((o) => o.on)), [asking, setAsking] = useState<Original>()
  return (
    <>
      {all.map((o) => (
        <div key={o.id} className="flex items-center gap-1 py-1.5 pr-2 pl-3">
          <RowText title={o.name} sub={[o.id === least?.id ? tr('originals.least') : '', o.on ? names?.get(o.on) : whoName(doc, o.by), stampText(o.at)].filter(Boolean).join(' · ')} wrap />
          <Button size="icon-sm" variant="ghost" className="rounded-full text-muted-foreground" title={tr('originals.load', { name: o.name })} aria-label={tr('originals.load', { name: o.name })} nativeButton={false} render={<a href={downloadUrl(m.id, o.id)} download={o.name} target="_blank" rel="noreferrer" onClick={(e) => fromHere(e, { ...m, name: o.name })} />}>
            <Download />
          </Button>
          {all.length > 1 && !read && (
            <IconButton title={tr('originals.delete', { name: o.name })} onClick={() => setAsking(o)}>
              <Trash className="size-4" />
            </IconButton>
          )}
        </div>
      ))}
      {asking && <DropOriginal m={m} original={asking} onClose={() => setAsking(undefined)} />}
    </>
  )
}

/** Where a file is described: its originals, usually one. */
export function OriginalsGroup({ m }: { m: Media }) {
  if (m.props.written || m.deletedAt || !m.ready) return null
  return (
    <Group title={originalsIn(m).length > 1 ? tr('originals.several') : tr('originals.one')}>
      <OriginalRows m={m} />
    </Group>
  )
}

/** Asks before one of several originals goes. Its name can stay as a note. */
export function DropOriginal({ m, original, onClose, onDone }: { m: Media; original: Original; onClose: () => void; onDone?: () => void }) {
  const { user } = useApp(), [note, setNote] = useState(nameWorth(original.name) > 3)
  const drop = () => {
    const patch = dropPatch(m, original.id, user, Date.now())
    if (patch) {
      patchMedia(m.id, patch)
      if (note) void addComment(user, { on: m.id }, tr('originals.was-called', { name: original.name }))
      onDone?.()
    }
    onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{tr('originals.delete-title', { name: original.name })}</DialogTitle>
          <DialogDescription>{original.on || (original.id === MAIN && m.homes?.length) ? tr('originals.delete-about-disk') : tr('originals.delete-about')}</DialogDescription>
        </DialogHeader>
        <SwitchRow label={tr('originals.keep-name')} checked={note} onChange={setNote} />
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {tr('common.cancel')}
          </Button>
          <Button variant="destructive" onClick={drop}>
            <Trash /> {tr('common.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
