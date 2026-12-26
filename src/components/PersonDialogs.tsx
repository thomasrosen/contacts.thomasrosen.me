import { Loader } from '@/components/icons'
import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { currentPhoto, displayName, getThing, kindOf, propsOf, propValue, restoreThing } from '@/model/ops'
import { shownValue } from '@/model/legalForms'
import { fieldsFor } from '@/model/fields'
import type { YThing } from '@/model/schema'
import { listBackups, loadBackup, type BackupInfo } from '@/model/sync'
import { cn } from '@/lib/utils'
import { Markdown } from './Markdown'

function Thumb({ id, className }: { id: string; className?: string }) {
  const src = usePhotoSrc(id)
  return (
    <span className={cn('block aspect-square overflow-hidden rounded-xl bg-muted', className)}>
      {src && <img src={src} alt="" className="size-full object-cover" />}
    </span>
  )
}

function SnapshotPreview({ thing }: { thing: YThing }) {
  const fields = fieldsFor(kindOf(thing))
  const rows = propsOf(thing).filter(([, p]) => p.get('key') !== 'note' && p.get('key') !== 'tag' && propValue(p).trim())
  const notes = propsOf(thing, 'note').map(([, p]) => propValue(p)).filter((t) => t.trim())
  const photo = currentPhoto(thing)
  return (
    <div className="grid gap-2 rounded-xl bg-muted/50 p-3 text-sm">
      <div className="flex items-center gap-3">
        {photo ? <Thumb id={photo} className="size-12 rounded-full" /> : null}
        <span className="text-base font-semibold">{displayName(thing)}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([id, p]) => {
          const key = p.get('key') as string
          const label = p.get('label') as string | undefined
          return (
            <div key={id} className="contents">
              <dt className="text-muted-foreground">
                {fields[key]?.label ?? key}
                {label ? ` (${label})` : ''}
              </dt>
              <dd className="truncate">{shownValue(key, propValue(p))}</dd>
            </div>
          )
        })}
      </dl>
      {notes.map((t, i) => (
        <p key={i} className="whitespace-pre-wrap">
          <Markdown text={t} />
        </p>
      ))}
      {thing.get('deletedAt') ? <p className="text-destructive">Damals im Papierkorb.</p> : null}
    </div>
  )
}

/** Older versions of one person or organisation, taken from the server's daily backups. */
export function HistoryDialog({ thingId: personId, open, onOpenChange }: { thingId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user, accessKey } = useApp()
  const [backups, setBackups] = useState<BackupInfo[] | null>(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<{ id: number; doc: Y.Doc } | null>(null)
  const [loading, setLoading] = useState<number | null>(null)

  useEffect(() => {
    if (!open) return
    setError('')
    setChosen(null)
    listBackups(accessKey)
      .then(setBackups)
      .catch((e) => setError(String(e.message ?? e)))
  }, [open, accessKey])

  useEffect(() => () => chosen?.doc.destroy(), [chosen])

  const snap = chosen ? getThing(chosen.doc, personId) : undefined

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Verlauf</DialogTitle>
          <DialogDescription>Stände aus den täglichen Server-Backups. Wiederherstellen ersetzt die aktuellen Angaben. Einzelne Felder haben zusätzlich ihren eigenen Verlauf (ⓘ).</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error} – der Verlauf ist nur online verfügbar.</p>}
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {backups?.map((b) => (
              <button
                key={b.id}
                className={cn('rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted', chosen?.id === b.id && 'bg-muted font-medium')}
                onClick={async () => {
                  setLoading(b.id)
                  try {
                    setChosen({ id: b.id, doc: await loadBackup(accessKey, b.id) })
                  } catch (e) {
                    setError(String((e as Error).message))
                  } finally {
                    setLoading(null)
                  }
                }}
              >
                {new Date(b.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
                {loading === b.id && <Loader className="ml-1 inline size-3 animate-spin" />}
              </button>
            ))}
            {backups && !backups.length && <p className="text-sm text-muted-foreground">Noch keine Backups – das erste entsteht spätestens heute Nacht.</p>}
          </div>
          <div className="grid content-start gap-3">
            {chosen && !snap && <p className="text-sm text-muted-foreground">Diesen Eintrag gab es zu diesem Zeitpunkt noch nicht.</p>}
            {snap && (
              <>
                <SnapshotPreview thing={snap} />
                <Button
                  onClick={() => {
                    if (!confirm('Diesen Stand wiederherstellen? Die aktuellen Angaben werden ersetzt.')) return
                    restoreThing(doc, user, personId, snap)
                    onOpenChange(false)
                  }}
                >
                  Diesen Stand wiederherstellen
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
