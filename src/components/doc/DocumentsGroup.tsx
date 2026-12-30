import { tr } from '@/i18n'
import { useState } from 'react'
import { useApp } from '@/context'
import { docTitle, documentsWith } from '@/model/documents'
import { useMediaVersion } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { useMediaTexts } from '@/model/mediaText'
import { AddRow, addRowClass, Group, useReadOnly } from '../Grouped'
import { pickDocuments } from './add'
import { docSub, DocThumb } from './DocThumb'
import { openDocument } from './Documents'

/** The documents of a person, organisation, place or event, on its page. */
export function DocumentsGroup({ id }: { id: string }) {
  const { doc, user } = useApp()
  const read = useReadOnly()
  const [all, setAll] = useState(false)
  useMediaVersion()
  useMediaTexts()
  const list = documentsWith(doc, id)
  if (!list.length && read) return null
  return (
    <Group help="documents" title={tr('common.documents')}>
      {list.slice(0, all ? undefined : 5).map((m) => (
        <button key={m.id} data-pick={filePick(m.id)} className={addRowClass} onClick={() => openDocument(m)}>
          <DocThumb m={m} className="size-9 shrink-0 rounded-md" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{docTitle(m)}</span>
            <span className="block truncate text-xs text-muted-foreground">{docSub(m)}</span>
          </span>
        </button>
      ))}
      {!all && list.length > 5 && (
        <button className={addRowClass} onClick={() => setAll(true)}>
          {tr('common.all-n', { n: list.length })}
        </button>
      )}
      <AddRow label={tr('documentsGroup.add')} onClick={() => void pickDocuments(user, [id])} />
    </Group>
  )
}
