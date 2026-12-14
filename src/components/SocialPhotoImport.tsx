import { Download, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { addPhoto, displayName, uid } from '@/model/ops'
import { resizePhoto, storePhoto } from '@/model/photos'
import type { YThing } from '@/model/schema'
import { ThingAvatar } from './ThingAvatar'

/**
 * Profile photo import for social media entries, via unavatar.io (CORS-enabled, no key needed;
 * the free tier allows 25 requests per day and IP). LinkedIn only for now: unavatar's Instagram
 * provider needs a paid plan, and LinkedIn/Instagram block direct server-side requests.
 */
const PROVIDERS: Record<string, { name: string; user: (v: string) => string | null; url: (u: string) => string }> = {
  linkedin: {
    name: 'LinkedIn',
    // accepts "name", "@name", "linkedin.com/in/name", "https://www.linkedin.com/in/name/?…"
    user: (v) => {
      const s = v.trim().replace(/^@/, '')
      const m = s.match(/linkedin\.com\/in\/([^/?#\s]+)/i)
      if (m) return decodeURIComponent(m[1])
      return /^[\w%.-]+$/.test(s) ? s : null
    },
    url: (u) => `https://unavatar.io/linkedin/user:${encodeURIComponent(u)}?fallback=false`,
  },
}

function photoImportFor(label: string, value: string) {
  const p = PROVIDERS[label.trim().toLowerCase()]
  const user = p && value.trim() ? p.user(value) : null
  return p && user ? { name: p.name, user, url: p.url(user) } : null
}

/** Small link under a social media value: load the profile photo, preview it, then take it over. */
export function SocialPhotoImport({ thing, label, value }: { thing: YThing; label: string; value: string }) {
  const source = photoImportFor(label, value)
  const [open, setOpen] = useState(false)
  if (!source) return null
  return (
    <>
      <button className="flex max-w-full items-center gap-1 pb-1 text-left text-xs whitespace-nowrap text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)}>
        <Download className="size-3 shrink-0" />
        <span className="truncate">Bild von {source.name} laden</span>
      </button>
      {open && <ImportDialog thing={thing} source={source} onClose={() => setOpen(false)} />}
    </>
  )
}

function ImportDialog({ thing, source, onClose }: { thing: YThing; source: NonNullable<ReturnType<typeof photoImportFor>>; onClose: () => void }) {
  const { doc, user } = useApp()
  const [blob, setBlob] = useState<Blob | null>(null)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    ;(async () => {
      try {
        const res = await fetch(source.url)
        if (res.status === 429) throw new Error('Tageslimit von unavatar erreicht (25 Abrufe pro Tag). Morgen nochmal versuchen.')
        if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`Kein Profilbild gefunden für „${source.user}“.`)
        const b = await res.blob()
        if (cancelled) return
        objectUrl = URL.createObjectURL(b)
        setBlob(b)
        setPreview(objectUrl)
      } catch (e) {
        if (!cancelled) setError(e instanceof TypeError ? 'unavatar.io ist nicht erreichbar.' : (e as Error).message)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [source.url, source.user])

  const accept = async () => {
    if (!blob) return
    setSaving(true)
    try {
      const resized = await resizePhoto(blob)
      const id = uid()
      await storePhoto(id, resized)
      addPhoto(doc, user, thing, id)
      onClose()
    } catch (e) {
      setError(`Bild konnte nicht gespeichert werden (${(e as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Profilbild von {source.name}</DialogTitle>
          <DialogDescription>
            Für {displayName(thing)} ({source.user}). Das bisherige Foto bleibt in der Fotoliste erhalten.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center gap-6 py-2">
          <figure className="flex flex-col items-center gap-1">
            <ThingAvatar thing={thing} size={96} />
            <figcaption className="text-xs text-muted-foreground">Bisher</figcaption>
          </figure>
          <span className="text-muted-foreground">→</span>
          <figure className="flex flex-col items-center gap-1">
            <span className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-muted">
              {preview ? <img src={preview} alt="" className="size-full object-cover" /> : !error && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
            </span>
            <figcaption className="text-xs text-muted-foreground">{source.name}</figcaption>
          </figure>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="items-center sm:justify-between">
          <a href="https://unavatar.io" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground">
            Bild via unavatar.io
          </a>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Abbrechen
            </Button>
            <Button onClick={accept} disabled={!blob || saving}>
              {saving && <Loader2 className="animate-spin" />} Übernehmen
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
