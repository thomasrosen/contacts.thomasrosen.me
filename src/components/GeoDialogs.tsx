import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { geoStats, useGeoVersion } from '@/model/geoCache'
import { spotCenter, type GeoKind, type GeoTarget } from '@/model/geoData'
import { cancelGeoLoading, loadPlaces, onGeoProgress, type GeoProgress } from '@/model/geoFetch'
import { missingPlaces } from '@/model/geoPeople'

/** Rough size of one place (measured: Berlin with surroundings 88 KB, Bonn 14 KB, a street 2.5 KB, a house 1 KB). */
const AVG_BYTES: Record<GeoKind, [number, number]> = {
  country: [8_000, 8_000],
  region: [6_000, 6_000],
  city: [3_000, 30_000],
  area: [2_000, 15_000],
  street: [500, 2_500],
  house: [300, 1_000],
}
/** around a bare position (spotTarget) there is more: streets, houses, water, green */
const SPOT_BYTES = [15_000, 30_000]
/** requests to OpenStreetMap per place (outline, surroundings) */
const REQUESTS: Record<GeoKind, [number, number]> = { country: [1, 1], region: [1, 1], city: [1, 2], area: [1, 2], street: [2, 2], house: [2, 2] }

export const fmtKB = (b: number) => (b < 1_000_000 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1_000_000).toFixed(1).replace('.', ',')} MB`)

export function estimate(targets: GeoTarget[], around: boolean) {
  const i = around ? 1 : 0
  let bytes = 0, requests = 0
  for (const t of targets) {
    bytes += spotCenter(t) ? SPOT_BYTES[i] : AVG_BYTES[t.kind][i]
    requests += REQUESTS[t.kind][i]
  }
  // about 1.5 s per request (Nominatim allows one per second, Overpass needs a moment)
  return { bytes, requests, minutes: Math.max(1, Math.round((requests * 1.5) / 60)) }
}

export function useGeoProgress() {
  const [p, setP] = useState<GeoProgress>({ done: 0, total: 0, failed: 0 })
  useEffect(() => onGeoProgress(setP), [])
  return p
}

/**
 * "Karten für alle Adressen laden": asks first, because it sends many requests to OpenStreetMap
 * (whose servers are run by volunteers). What is loaded is kept for everyone, so it is only needed
 * once per place.
 */
export function LoadAllDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc } = useApp()
  const geoVersion = useGeoVersion()
  const progress = useGeoProgress()
  const [around, setAround] = useState(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const missing = useMemo(() => (open ? missingPlaces(doc) : []), [open, doc, geoVersion])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => geoStats(), [geoVersion, open])
  const est = estimate(missing, around)
  const count = (k: GeoKind) => missing.filter((t) => t.kind === k).length
  const running = progress.total > 0
  const parts = [
    [count('country'), 'Länder'],
    [count('city'), 'Orte'],
    [count('street'), 'Straßen'],
    [count('house'), 'Häuser'],
  ].filter(([n]) => n) as [number, string][]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Karten für alle Adressen laden</DialogTitle>
          <DialogDescription>
            Lädt für jede Adresse Land, Ort, Straße und Haus von OpenStreetMap, vereinfacht, damit die Karte auch offline geht. Was einmal geladen ist, bekommen alle anderen
            automatisch mit.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            Auf diesem Gerät: {stats.n - stats.missing} Orte ({fmtKB(stats.bytes)})
            {stats.missing > 0 && ` · ${stats.missing} nicht gefunden`}
          </p>
          {running ? (
            <div className="grid gap-2">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> {progress.done} von {progress.total}
                {progress.current && ` · ${progress.current}`}
                {progress.failed > 0 && ` · ${progress.failed} fehlgeschlagen`}
              </p>
            </div>
          ) : missing.length ? (
            <>
              <p>
                Es fehlen <span className="font-medium">{parts.map(([n, l]) => `${n} ${l}`).join(', ')}</span>.
              </p>
              <label className="flex items-center justify-between gap-2">
                <span>
                  Mit Umgebung
                  <span className="block text-xs text-muted-foreground">Flüsse, Parks und große Straßen bei Orten, Nachbarstraßen, Häuser daneben</span>
                </span>
                <Switch checked={around} onCheckedChange={setAround} />
              </label>
              <p className="rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                Etwa {fmtKB(est.bytes)} Speicher, {est.requests} Anfragen an OpenStreetMap, dauert ungefähr {est.minutes} {est.minutes === 1 ? 'Minute' : 'Minuten'}. Bitte nur
                nutzen, wenn nötig: die Server von OpenStreetMap werden von Freiwilligen betrieben.
              </p>
            </>
          ) : (
            <p>Alle Adressen sind schon auf der Karte.</p>
          )}
        </div>
        <DialogFooter>
          {running ? (
            <Button variant="outline" onClick={cancelGeoLoading}>
              Abbrechen
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Schließen
              </Button>
              {missing.length > 0 && (
                <Button disabled={!navigator.onLine} onClick={() => void loadPlaces(missing, { around })}>
                  {navigator.onLine ? `${missing.length} Orte laden` : 'Offline'}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
