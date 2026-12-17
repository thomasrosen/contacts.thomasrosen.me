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
 * the free tier allows 25 requests per day and IP). LinkedIn/Instagram block direct server-side
 * requests, and unavatar's Instagram provider needs a paid plan, so Instagram uses the Threads
 * provider (Threads accounts share the Instagram username).
 */
type Provider = { name: string; via?: string; credit?: { label: string; href: string }; user: (v: string) => string | null; url: (u: string, key: string) => string }

/** "name", "@name" or a profile URL on one of `hosts` (first path segment, "@" stripped). */
const username = (hosts: RegExp, path: RegExp = /^\/@?([^/?#\s]+)/) => (v: string) => {
  const s = v.trim()
  const url = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?([^/\s]+)(\/[^\s]*)?$/i)
  if (url && hosts.test(url[1])) {
    const m = (url[2] ?? '').match(path)
    return m ? decodeURIComponent(m[1]).replace(/^@/, '') : null
  }
  const u = s.replace(/^@/, '')
  return /^[\w%.-]+$/.test(u) ? u : null
}

const unavatar = (provider: string, prefix = '') => (u: string, _key: string) => `https://unavatar.io/${provider}/${prefix}${encodeURIComponent(u)}?fallback=false`

const THREADS = username(/^threads\.(net|com)$/i)
const X: Provider = { name: 'X', user: username(/^(x|twitter)\.com$/i), url: unavatar('x') }

const PROVIDERS: Record<string, Provider> = {
  linkedin: { name: 'LinkedIn', user: username(/^linkedin\.com$/i, /^\/in\/([^/?#\s]+)/), url: unavatar('linkedin', 'user:') },
  instagram: { name: 'Instagram', via: 'Threads', user: username(/^instagram\.com$/i), url: unavatar('threads') },
  threads: { name: 'Threads', user: THREADS, url: unavatar('threads') },
  // unavatar's Snapchat provider finds nothing; the worker reads the public profile page instead
  snapchat: {
    name: 'Snapchat',
    credit: { label: 'Bild von snapchat.com', href: 'https://www.snapchat.com' },
    user: username(/^snapchat\.com$/i, /^\/(?:add\/)?@?([^/?#\s]+)/),
    url: (u, key) => `/api/snapchat-photo?user=${encodeURIComponent(u)}&key=${encodeURIComponent(key)}`,
  },
  x: X,
  twitter: X,
}

function photoImportFor(label: string, value: string, key: string) {
  const p = PROVIDERS[label.trim().toLowerCase()]
  const user = p && value.trim() ? p.user(value) : null
  const credit = p?.credit ?? { label: 'Bild via unavatar.io', href: 'https://unavatar.io' }
  return p && user ? { name: p.name, via: p.via, credit, user, url: p.url(user, key) } : null
}

/** Small link under a social media value: load the profile photo, preview it, then take it over. */
export function SocialPhotoImport({ thing, label, value }: { thing: YThing; label: string; value: string }) {
  const { accessKey } = useApp()
  const source = photoImportFor(label, value, accessKey)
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
            Für {displayName(thing)} ({source.user}{source.via && `, Bild vom gleichnamigen ${source.via}-Profil`}). Das bisherige Foto bleibt in der Fotoliste erhalten.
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
          <a href={source.credit.href} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground">
            {source.credit.label}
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
