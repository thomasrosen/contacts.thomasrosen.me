import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { sayNote, useSaid } from '@/hooks/useAreas'
import { tr, type Key } from '@/i18n'
import { NotYours, type Refusal } from '@/model/areas/takeOut'
import { Notice } from './Notice'
import { ResetDialog } from './Recovery'

const SAYS: Record<'refused' | Refusal, Key> = { refused: 'areas.note-refused', entry: 'areas.note-entry', thing: 'areas.note-thing', merge: 'areas.note-merge', read: 'areas.note-read', file: 'areas.note-file' }

/** What stands in the note: for the server's refusal with the way out, loading this device anew. */
export function AreaNote({ note, onReload }: { note: 'refused' | Refusal; onReload?: () => void }) {
  return (
    <Notice tone={note === 'refused' ? 'danger' : 'warning'} className="pointer-events-auto flex max-w-md items-center gap-3 bg-background shadow-lg ring-1 ring-black/10 dark:ring-white/15">
      <span className="min-w-0 flex-1">{tr(SAYS[note])}</span>
      {note === 'refused' && (
        <Button size="sm" variant="secondary" onClick={onReload}>
          {tr('common.reload')}
        </Button>
      )}
    </Notice>
  )
}

/**
 * Says over everything what was not done because it is not theirs to do (the app asks before it writes), and
 * what the server did not take: from then on it takes nothing more of this device in that area, until the
 * device has loaded everything anew.
 */
export function AreaNotes() {
  const { provider } = useApp(), note = useSaid((s) => s.note), [reset, setReset] = useState(false)
  useEffect(() => {
    const hear = (text: string) => {
      if ((JSON.parse(text) as { refused?: string[] }).refused?.length) sayNote('refused')
    }
    provider.on('custom-message', hear)
    return () => provider.off('custom-message', hear)
  }, [provider])
  useEffect(() => {
    const see = (e: ErrorEvent | PromiseRejectionEvent) => {
      const err: unknown = 'reason' in e ? e.reason : e.error
      if (!(err instanceof NotYours)) return
      e.preventDefault()
      sayNote(err.what)
    }
    addEventListener('error', see)
    addEventListener('unhandledrejection', see)
    return () => {
      removeEventListener('error', see)
      removeEventListener('unhandledrejection', see)
    }
  }, [])
  useEffect(() => {
    if (!note || note === 'refused') return
    const timer = setTimeout(() => sayNote(undefined), 8000)
    return () => clearTimeout(timer)
  }, [note])
  return (
    <>
      {note && (
        <div role="alert" className="pointer-events-none fixed inset-x-0 bottom-24 z-100 flex justify-center px-4">
          <AreaNote note={note} onReload={() => setReset(true)} />
        </div>
      )}
      <ResetDialog mode="reload" open={reset} onOpenChange={setReset} />
    </>
  )
}
