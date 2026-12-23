import { ChevronRight, ClipboardPaste, Loader2, MapPin, Pencil, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { placeSpot } from '@/model/geoPeople'
import { getThing, kindOf } from '@/model/ops'
import { readShared } from '@/model/placeFind'
import { coordinates, mapLinkIn } from '@/model/placeLinks'
import { createPlace, orgAddress, placeInfo, whereIs } from '@/model/places'
import { addShared } from '@/model/placesImport'
import { KIND } from '@/model/schema'
import { requestMapCamera, requestPlacing } from './mapCamera'

/** A new place that belongs to nobody yet: from a link of Google Maps or Apple Karten (what has a name there is an organisation), from a tap on the map, or empty. Its page opens. */
export function PlaceAddDialog({ onClose }: { onClose: () => void }) {
  const { doc, user, accessKey, select, setMainView, setListOpen, setSheetSnap, compact } = useApp()
  const [text, setText] = useState('')
  const [state, setState] = useState<'' | 'loading' | string>('')
  const latest = useRef(0)
  // closed while it was still reading: nothing is added any more
  useEffect(() => () => void latest.current++, [])

  const read = async (s: string) => {
    setText(s)
    const n = ++latest.current
    if (!s.trim()) return setState('')
    if (!mapLinkIn(s) && !coordinates(s)) return setState('Das ist kein Link aus Google Maps oder Apple Karten.')
    setState('loading')
    try {
      const p = await readShared(s, accessKey, true)
      if (n !== latest.current) return
      if (p?.list) return setState('Das ist eine Liste. Listen kommen über Einstellungen → Importieren.')
      if (!p || !(p.name || p.parts || p.geo)) return setState('In diesem Link steckt kein Ort.')
      const id = addShared(doc, user, p), t = getThing(doc, id)
      const org = kindOf(t) === KIND.org, adr = org ? orgAddress(t) : undefined
      const { center } = placeSpot(org ? (adr ? whereIs(doc, adr) : { parts: {} }) : t ? placeInfo(doc, id, t) : { parts: p.parts! })
      select(org ? { kind: 'things', ids: [id] } : t ? { kind: 'place', id } : { kind: 'adr', facet: 'streetAddress', parts: p.parts! })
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
  const onMap = () => {
    onClose()
    setMainView('map')
    if (compact) {
      setListOpen(false)
      setSheetSnap('peek')
    }
    requestPlacing()
  }
  const empty = () => {
    select({ kind: 'place', id: createPlace(doc, user, {}) })
    onClose()
  }
  const row = 'flex w-full items-center gap-3 px-3 py-3 text-left text-sm hover:bg-muted'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ort hinzufügen</DialogTitle>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              className="h-10 w-full rounded-lg bg-muted pr-8 pl-3 text-base outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring/40 sm:text-sm"
              value={text}
              onChange={(e) => void read(e.target.value)}
              placeholder="Karten-Link"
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
        {state && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {state === 'loading' ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Ort wird gesucht …
              </>
            ) : (
              state
            )}
          </p>
        )}
        <div className="divide-y overflow-hidden rounded-xl bg-muted/60">
          <button className={row} onClick={onMap}>
            <MapPin className="size-4 text-muted-foreground" /> <span className="flex-1">Auf der Karte wählen</span> <ChevronRight className="size-4 text-muted-foreground" />
          </button>
          <button className={row} onClick={empty}>
            <Pencil className="size-4 text-muted-foreground" /> <span className="flex-1">Selbst ausfüllen</span> <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
