import { tr } from '@/i18n'
import { type ReactNode, useEffect, useState } from 'react'
import { languageOf } from '@/model/codeInks'
import { docKind, isCode, type Media } from '@/model/media'
import { mediaFile } from '@/model/mediaPictures'
import { readPlain } from '@/model/writtenText'
import { Loading, NotShown } from './DocumentPage'
import { TextEditor } from './TextEditor'

/** What is even larger no browser holds as a text. */
const MOST = 200_000_000

/** A file that is plain text, all of it, only to look at and copy: Markdown as it is read, everything else letter by letter with colours. `otherwise`: what is there when it is no text. */
export function PlainFile({ m, side, otherwise = <NotShown m={m} /> }: { m: Media; /** in the side pane */ side?: boolean; otherwise?: ReactNode }) {
  const [read, setRead] = useState<{ id: string; text?: string }>(), large = m.size > MOST
  useEffect(() => {
    if (large) return
    let on = true
    void mediaFile(m)
      .then(async (file) => readPlain(new Uint8Array(await file.arrayBuffer()))?.text)
      .catch(() => undefined)
      .then((text) => on && setRead({ id: m.id, text }))
    return () => void (on = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready, large])
  if (large) return otherwise
  if (read?.id !== m.id) return <Loading />
  if (read.text === undefined) return otherwise
  const prose = docKind(m) === 'text' && !isCode(m)
  return <TextEditor key={m.id} id={m.id} raw={!prose} language={prose ? undefined : languageOf(m, read.text)} plain={side} fixed={read.text} placeholder={tr('common.text')} />
}
