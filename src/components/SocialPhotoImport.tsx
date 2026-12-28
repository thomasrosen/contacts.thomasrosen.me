import { tr } from '@/i18n'
import { Check, Download, Loader } from '@/components/icons'
import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { displayName, thingIdOf } from '@/model/ops'
import { addProfilePhoto, profileMedia, setProfilePhoto } from '@/model/profilePhoto'
import type { YProp, YThing } from '@/model/schema'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { ThingAvatar } from './ThingAvatar'
import { onMain } from '@/model/servers'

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
  linkedin: { name: tr('socialPhoto.linkedin'), user: username(/^linkedin\.com$/i, /^\/in\/([^/?#\s]+)/), url: unavatar('linkedin', 'user:') },
  instagram: { name: tr('socialPhoto.instagram'), via: tr('socialPhoto.threads'), user: username(/^instagram\.com$/i), url: unavatar('threads') },
  threads: { name: tr('socialPhoto.threads'), user: THREADS, url: unavatar('threads') },
  // unavatar's Snapchat provider finds nothing; the worker reads the public profile page instead
  snapchat: {
    name: tr('socialPhoto.snapchat'),
    credit: { label: tr('socialPhoto.from-snapchat'), href: 'https://www.snapchat.com' },
    user: username(/^snapchat\.com$/i, /^\/(?:add\/)?@?([^/?#\s]+)/),
    url: (u, key) => onMain(`/api/snapchat-photo?user=${encodeURIComponent(u)}&key=${encodeURIComponent(key)}`),
  },
  x: X,
  twitter: X,
}

function photoImportFor(label: string, value: string, key: string) {
  const p = PROVIDERS[label.trim().toLowerCase()]
  const user = p && value.trim() ? p.user(value) : null
  const credit = p?.credit ?? { label: tr('socialPhoto.from-unavatar'), href: 'https://unavatar.io' }
  return p && user ? { name: p.name, via: p.via, credit, user, url: p.url(user, key) } : null
}

type Source = NonNullable<ReturnType<typeof photoImportFor>>

/** Fetches a profile photo; null = there is none (don't try again), throws on errors worth retrying. */
async function fetchProfilePhoto(source: Source): Promise<Blob | null> {
  const res = await fetch(source.url)
  if (res.status === 429) throw new Error(tr('socialPhoto.limit'))
  if (res.status === 401) throw new Error(tr('socialPhoto.not-signed-in'))
  if (res.status >= 500 && res.status !== 502) throw new Error(tr('socialPhoto.unreachable-status', { status: res.status }))
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return null
  return res.blob()
}

const fetchedKey = (s: Source) => `${s.name}:${s.user}`
/** Remembered on the entry, so a profile is only fetched once (also on other devices). */
const markFetched = (doc: Y.Doc, prop: YProp, s: Source) => doc.transact(() => prop.set('photoFetched', fetchedKey(s)))

async function savePhoto(doc: Y.Doc, user: string, thing: YThing, prop: YProp, source: Source, blob: Blob, select: boolean) {
  const file = new File([blob], `${source.name} ${source.user}.${blob.type.split('/')[1] || 'jpg'}`, { type: blob.type })
  await addProfilePhoto(doc, user, thingIdOf(thing)!, file, { select, source: { service: source.name, user: source.user } })
  markFetched(doc, prop, source)
}

const inFlight = new Set<string>()

/**
 * Under a social media value: the profile photo is loaded automatically once (into the photo
 * library, without replacing the current photo) and shown small; one click makes it the photo.
 * "Bild … laden" loads it again with a preview.
 */
export function SocialPhotoImport({ thing, propId, prop, label, value }: { thing: YThing; propId: string; prop: YProp; label: string; value: string }) {
  const { doc, user, accessKey } = useApp()
  const source = photoImportFor(label, value, accessKey)
  useMediaVersion()
  const existing = source ? mediaWith(doc, thingIdOf(thing)!).find((m) => m.props.source?.service === source.name && m.props.source.user === source.user) : undefined
  const mini = useMediaSrc(existing, 64)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const key = source && `${propId}|${fetchedKey(source)}`

  // preload once per entry and username, shortly after typing stops
  useEffect(() => {
    if (!source || !key || existing || prop.get('photoFetched') === fetchedKey(source) || inFlight.has(key)) return
    let cancelled = false
    const timer = setTimeout(async () => {
      if (cancelled || inFlight.has(key)) return
      inFlight.add(key)
      setLoading(true)
      try {
        const blob = await fetchProfilePhoto(source)
        if (blob) await savePhoto(doc, user, thing, prop, source, blob, false)
        else markFetched(doc, prop, source)
      } catch {
        // rate limit or offline: try again next time the contact is opened
      } finally {
        inFlight.delete(key)
        setLoading(false)
      }
    }, 1500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!existing])

  if (!source) return null
  const link = 'flex items-center gap-1 text-left text-xs whitespace-nowrap text-muted-foreground hover:text-foreground'
  return (
    <>
      <div className="flex max-w-full items-center gap-2 pb-1">
        {existing && mini && <img src={mini} alt="" className="size-5 shrink-0 rounded-full object-cover" title={tr('socialPhoto.picture-of', { name: source.name })} />}
        {existing ? (
          profileMedia(thing) === existing.id ? (
            <span className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
              <Check className="size-3 shrink-0" /> {tr('socialPhoto.is-profile-picture')}
            </span>
          ) : (
            <button className={cn(link, 'text-primary hover:text-primary/80')} onClick={() => void setProfilePhoto(doc, user, thingIdOf(thing)!, existing.id).catch(() => {})}>
              {tr('socialPhoto.use')}
            </button>
          )
        ) : loading ? (
          <span className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground">
            <Loader className="size-3 animate-spin" /> {tr('socialPhoto.loading', { name: source.name })}
          </span>
        ) : null}
        {!loading && (
          <button className={cn(link, !existing && 'min-w-0')} onClick={() => setOpen(true)} title={tr('socialPhoto.load', { name: source.name })}>
            <Download className="size-3 shrink-0" />
            <span className="truncate">{existing ? tr('common.reload') : tr('socialPhoto.load', { name: source.name })}</span>
          </button>
        )}
      </div>
      {open && <ImportDialog thing={thing} prop={prop} source={source} onClose={() => setOpen(false)} />}
    </>
  )
}

function ImportDialog({ thing, prop, source, onClose }: { thing: YThing; prop: YProp; source: Source; onClose: () => void }) {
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
        const b = await fetchProfilePhoto(source)
        if (!b) throw new Error(tr('socialPhoto.none-found', { user: source.user }))
        if (cancelled) return
        objectUrl = URL.createObjectURL(b)
        setBlob(b)
        setPreview(objectUrl)
      } catch (e) {
        if (!cancelled) setError(e instanceof TypeError ? tr('socialPhoto.unreachable') : (e as Error).message)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.url, source.user])

  const accept = async () => {
    if (!blob) return
    setSaving(true)
    try {
      await savePhoto(doc, user, thing, prop, source, blob, true)
      onClose()
    } catch (e) {
      setError(tr('socialPhoto.not-saved', { message: (e as Error).message }))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr('socialPhoto.profile-picture-of', { name: source.name })}</DialogTitle>
          <DialogDescription>
            {tr('socialPhoto.for-thing', { thing: displayName(thing), user: source.user })}{source.via && tr('socialPhoto.same-name-profile', { via: source.via })}{tr('socialPhoto.photo-stays')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center gap-6 py-2">
          <figure className="flex flex-col items-center gap-1">
            <ThingAvatar thing={thing} size={96} />
            <figcaption className="text-xs text-muted-foreground">{tr('socialPhoto.current')}</figcaption>
          </figure>
          <span className="text-muted-foreground">→</span>
          <figure className="flex flex-col items-center gap-1">
            <span className="flex size-24 items-center justify-center overflow-hidden rounded-full bg-muted">
              {preview ? <img src={preview} alt="" className="size-full object-cover" /> : !error && <Loader className="size-5 animate-spin text-muted-foreground" />}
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
              {tr('common.cancel')}
            </Button>
            <Button onClick={accept} disabled={!blob || saving}>
              {saving && <Loader className="animate-spin" />} {tr('common.apply')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
