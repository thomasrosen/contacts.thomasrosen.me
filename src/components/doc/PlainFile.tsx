import { tr } from '@/i18n'
import { type ReactNode, useEffect, useState } from 'react'
import type { Media } from '@/model/media'
import { mediaFile } from '@/model/mediaStore'
import { readPlain } from '@/model/writtenText'
import { Notice } from '../Notice'
import { Loading, NotShown } from './DocumentPage'
import { TextEditor } from './TextEditor'

/** So much of a file is shown; one above the second is not even loaded. */
const SHOWN = 2_000_000, MOST = 50_000_000

/** A file that is plain text, letter by letter, only to look at and copy. `otherwise`: what is there when it is no text. */
export function PlainFile({ m, side, otherwise = <NotShown m={m} /> }: { m: Media; /** in the side pane */ side?: boolean; otherwise?: ReactNode }) {
  const [read, setRead] = useState<{ id: string; is: ReturnType<typeof readPlain> }>(), large = m.size > MOST
  useEffect(() => {
    if (large) return
    let on = true
    void mediaFile(m)
      .then(async (file) => readPlain(new Uint8Array(await file.slice(0, SHOWN + 4).arrayBuffer()), SHOWN))
      .catch(() => null)
      .then((is) => on && setRead({ id: m.id, is }))
    return () => void (on = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready, large])
  if (large) return otherwise
  if (read?.id !== m.id) return <Loading />
  if (!read.is) return otherwise
  return (
    <>
      {read.is.cut && (
        <div className="mx-auto max-w-3xl px-3 sm:px-8">
          <Notice>{tr('documentPage.only-start')}</Notice>
        </div>
      )}
      <TextEditor key={m.id} id={m.id} raw plain={side} fixed={read.is.text} placeholder={tr('common.text')} />
    </>
  )
}
