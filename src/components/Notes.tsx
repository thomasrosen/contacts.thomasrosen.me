import { tr } from '@/i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { useMediaTexts } from '@/model/mediaText'
import { addNote, noteDocument, noteText } from '@/model/notes'
import { removeProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { InfoButton } from './Fields'
import { RemoveButton, useReadOnly } from './Grouped'
import { Markdown } from './Markdown'
import { showPhoto } from './photo/open'

const open = (id: string) => showPhoto(id, { list: [id] })
const openNote = async (user: string, t: YThing, propId: string, prop: YProp) => open(await noteDocument(user, t, propId, prop))
/** A new note, open to be written. */
export const newNote = async (doc: Y.Doc, user: string, t: YThing, day?: string) => open(await addNote(doc, user, t, day))

/**
 * A note in the person's card: only its first five lines, never editable here. A click opens
 * it as the document it is, in the main view.
 */
export function NotePreview({ thing, propId, prop, removable, placeholder }: { thing: YThing; propId: string; prop: YProp; removable: boolean; placeholder: string }) {
  const { doc, user } = useApp()
  useMediaTexts()
  const text = noteText(propId, prop)
  const box = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  const read = useReadOnly()
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text])
  if (read && !text.trim()) return null
  return (
    <div className="flex items-start gap-2 px-3 py-1">
      {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
      <button className="group min-w-0 flex-1 py-2 text-left text-sm" onClick={() => void openNote(user, thing, propId, prop)}>
        <p ref={box} className={text.trim() ? 'line-clamp-5 break-words whitespace-pre-wrap' : 'text-muted-foreground/60'}>
          {text.trim() ? <Markdown text={text} /> : placeholder}
        </p>
        {cut && <span className="mt-2 inline-block cursor-pointer text-xs font-medium text-primary opacity-60 transition-opacity group-hover:opacity-100">{tr('common.show-more')}</span>}
      </button>
      <InfoButton prop={prop} thing={thing} fieldKey="note" />
    </div>
  )
}
