import { tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { stampText } from '@/i18n/when'
import type { Media } from '@/model/media'
import { setText, textVersions } from '@/model/mediaText'
import { whoName } from '@/model/ops'
import { reasonOf } from '@/model/sendReason'
import type { TextVersion } from '@/model/writtenText'
import { Group, useReadOnly } from '../Grouped'
import { Markdown } from '../Markdown'

/** What a text said before: who wrote it and when, to read and to bring back. */
export function Versions({ m }: { m: Media }) {
  const { doc } = useApp(), read = useReadOnly()
  const [list, setList] = useState<TextVersion[] | 'loading' | { failed: string }>()
  const [open, setOpen] = useState<TextVersion | null>(null)
  if (!m.props.written) return null
  const load = () => {
    setList('loading')
    textVersions(m.id).then(setList, (err) => setList({ failed: reasonOf(err) }))
  }
  return (
    <Group title={tr('common.history')}>
      {Array.isArray(list) ? (
        list.map((v) => (
          <ListRow key={v.n} onClick={() => setOpen(v)}>
            <RowText title={stampText(v.at)} sub={whoName(doc, v.by)} />
          </ListRow>
        ))
      ) : (
        <ListRow disabled={list === 'loading'} onClick={load}>
          <span className="text-sm font-medium">{tr('versions.show')}</span>
        </ListRow>
      )}
      {typeof list === 'object' && 'failed' in list && <p role="status" className="px-3 py-2.5 text-sm text-muted-foreground">{list.failed}</p>}
      {Array.isArray(list) && !list.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('versions.none')}</p>}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent full className="flex flex-col sm:max-w-2xl">
          <DialogTitle>{open && `${stampText(open.at)} · ${whoName(doc, open.by)}`}</DialogTitle>
          <div className="min-h-0 flex-1 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere select-text">{open && <Markdown text={open.text} />}</div>
          {!read && (
            <Button
              className="justify-self-end"
              onClick={() => {
                if (open) void setText(m.id, open.text)
                setOpen(null)
                setList(undefined)
              }}
            >
              {tr('common.restore')}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </Group>
  )
}
