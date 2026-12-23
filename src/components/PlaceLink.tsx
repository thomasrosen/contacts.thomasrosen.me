import { ClipboardPaste, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { placeSpot } from '@/model/geoPeople'
import { getThing } from '@/model/ops'
import { readShared } from '@/model/placeFind'
import { coordinates, mapLinkIn } from '@/model/placeLinks'
import { placeInfo } from '@/model/places'
import { addShared } from '@/model/placesImport'
import { requestMapCamera } from './mapCamera'

export const LINK_FAILED = 'In diesem Link steckt kein Ort.'

/** Adds the place of a link from Google Maps or Apple Karten: paste it, and its page opens. */
export function PlaceLinkDialog({ onClose }: { onClose: () => void }) {
  const { doc, user, accessKey, select } = useApp()
  const [text, setText] = useState('')
  const [state, setState] = useState<'' | 'loading' | string>('')
  const latest = useRef(0)
  // closed while it was still reading: nothing is added any more
  useEffect(() => () => void latest.current++, [])

  const read = async (s: string) => {
    setText(s)
    const n = ++latest.current
    if (!s.trim()) return setState('')
    if (!mapLinkIn(s) && !coordinates(s)) return setState('Link aus Google Maps oder Apple Karten einfügen.')
    setState('loading')
    try {
      const p = await readShared(s, accessKey, true)
      if (n !== latest.current) return
      if (p?.list) return setState('Das ist eine Liste. Listen kommen über Einstellungen → Importieren.')
      if (!p || !(p.name || p.parts || p.geo)) return setState(LINK_FAILED)
      const { id } = addShared(doc, user, p)
      const { center } = placeSpot(placeInfo(doc, id, getThing(doc, id)!))
      select({ kind: 'place', id })
      if (center) requestMapCamera({ center, zoom: 15 })
      onClose()
    } catch {
      if (n === latest.current) setState(navigator.onLine ? 'Der Link ließ sich nicht lesen.' : 'Das geht nur online.')
    }
  }
  const paste = async () => {
    try {
      await read(await navigator.clipboard.readText())
    } catch {
      setState('Der Browser erlaubt das nicht. Bitte ins Feld einfügen.')
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ort aus Link hinzufügen</DialogTitle>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              className="h-10 w-full rounded-lg bg-muted pr-8 pl-3 text-base outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring/40 sm:text-sm"
              value={text}
              onChange={(e) => void read(e.target.value)}
              placeholder="Google Maps oder Apple Karten"
              aria-label="Link"
              autoFocus
              autoComplete="off"
            />
            {text && (
              <button className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" title="Leeren" onClick={() => void read('')}>
                <X className="size-4" />
              </button>
            )}
          </div>
          <Button variant="secondary" className="h-10" onClick={() => void paste()}>
            <ClipboardPaste /> Einfügen
          </Button>
        </div>
        <p className="flex min-h-5 items-center gap-2 text-sm text-muted-foreground" role="status">
          {state === 'loading' ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Ort wird gesucht …
            </>
          ) : (
            state
          )}
        </p>
      </DialogContent>
    </Dialog>
  )
}
