import { ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { addPhoto, deletePhoto, displayName, entriesOf, notesOf, photosOf, restorePerson, tagsOf, uid, selectPhoto } from '@/model/ops'
import { resizePhoto, storePhoto } from '@/model/photos'
import { FIELDS, getRoots, typeLabel, type FieldKey, type YPerson } from '@/model/schema'
import { listBackups, loadBackup, type BackupInfo } from '@/model/sync'
import { cn } from '@/lib/utils'
import { PersonAvatar } from './PersonAvatar'

function Thumb({ id, className }: { id: string; className?: string }) {
  const src = usePhotoSrc(id)
  return (
    <span className={cn('block aspect-square overflow-hidden rounded-xl bg-muted', className)}>
      {src && <img src={src} alt="" className="size-full object-cover" />}
    </span>
  )
}

export function PhotoDialog({ person, open, onOpenChange }: { person: YPerson; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photos = photosOf(person)

  const upload = async (file: File) => {
    setBusy(true)
    setError('')
    try {
      const blob = await resizePhoto(file)
      const id = uid()
      await storePhoto(id, blob)
      addPhoto(doc, user, person, id)
    } catch (e) {
      setError(`Bild konnte nicht gelesen werden (${(e as Error).message})`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Foto von {displayName(person)}</DialogTitle>
          <DialogDescription>Wird auf 512×512 verkleinert (ca. 30–45 KB). Frühere Fotos bleiben erhalten, bis sie gelöscht werden.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <PersonAvatar person={person} size={160} />
          <div className="flex gap-2">
            <Button onClick={() => fileRef.current?.click()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />} Neues Foto…
            </Button>
            {photos.some((p) => p.current) && (
              <Button variant="outline" onClick={() => selectPhoto(doc, user, person, null)}>
                Kein Foto
              </Button>
            )}
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void upload(f)
            }}
          />
        </div>
        {photos.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-medium">Alle Fotos</p>
            <div className="grid grid-cols-4 gap-2">
              {photos.map((ph) => (
                <div key={ph.id} className="group relative">
                  <button className="block w-full" title={`Verwenden (hinzugefügt von ${ph.addedBy})`} onClick={() => selectPhoto(doc, user, person, ph.id)}>
                    <Thumb id={ph.id} className={cn(ph.current && 'ring-2 ring-primary ring-offset-2')} />
                  </button>
                  <button
                    className="absolute top-1 right-1 hidden rounded-full bg-background/90 p-1 shadow group-hover:block"
                    title="Foto löschen"
                    onClick={() => confirm('Dieses Foto löschen? (In Server-Backups bleibt es noch eine Weile erhalten.)') && deletePhoto(doc, user, person, ph.id)}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SnapshotPreview({ person }: { person: YPerson }) {
  const rows = entriesOf(person).filter(([, e]) => String(e.get('value') ?? '').trim())
  const notes = notesOf(person).map(([, n]) => (n.get('text') as Y.Text).toString()).filter((t) => t.trim())
  const photo = person.get('photo') as string | undefined
  return (
    <div className="grid gap-2 rounded-xl bg-muted/50 p-3 text-sm">
      <div className="flex items-center gap-3">
        {photo ? <Thumb id={photo} className="size-12 rounded-full" /> : null}
        <span className="text-base font-semibold">{displayName(person)}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([id, e]) => {
          const field = e.get('field') as FieldKey
          return (
            <div key={id} className="contents">
              <dt className="text-muted-foreground">
                {FIELDS[field]?.label}
                {FIELDS[field]?.types ? ` (${typeLabel(field, e.get('type') as string)})` : ''}
              </dt>
              <dd className="truncate">{String(e.get('value'))}</dd>
            </div>
          )
        })}
      </dl>
      {tagsOf(person).length > 0 && <p className="text-muted-foreground">Schlagwörter: {tagsOf(person).join(', ')}</p>}
      {notes.map((t, i) => (
        <p key={i} className="whitespace-pre-wrap">
          {t}
        </p>
      ))}
      {person.get('deletedAt') ? <p className="text-destructive">Damals im Papierkorb.</p> : null}
    </div>
  )
}

/** Older versions of one person, taken from the server's daily backups. */
export function HistoryDialog({ personId, open, onOpenChange }: { personId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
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

  const snap = chosen ? getRoots(chosen.doc).persons.get(personId) : undefined

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Verlauf</DialogTitle>
          <DialogDescription>Stände aus den täglichen Server-Backups. Wiederherstellen überschreibt die aktuellen Angaben dieser Person.</DialogDescription>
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
                {loading === b.id && <Loader2 className="ml-1 inline size-3 animate-spin" />}
              </button>
            ))}
            {backups && !backups.length && <p className="text-sm text-muted-foreground">Noch keine Backups – das erste entsteht spätestens heute Nacht.</p>}
          </div>
          <div className="grid content-start gap-3">
            {chosen && !snap && <p className="text-sm text-muted-foreground">Die Person gab es zu diesem Zeitpunkt noch nicht.</p>}
            {snap && (
              <>
                <SnapshotPreview person={snap} />
                <Button
                  onClick={() => {
                    if (!confirm('Diesen Stand wiederherstellen? Die aktuellen Angaben werden ersetzt.')) return
                    restorePerson(doc, user, personId, snap)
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
