import { tr } from '@/i18n'
import { Loader } from '@/components/icons'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { geoStats, useGeoVersion } from '@/model/geoCache'
import { type GeoKind, type GeoTarget } from '@/model/geoData'
import { cancelGeoLoading, loadPlaces, onGeoProgress, type GeoProgress } from '@/model/geoFetch'
import { missingPlaces } from '@/model/geoPeople'

/** Requests to OpenStreetMap per place (a street also asks for all its parts). */
const requestsFor = (targets: GeoTarget[]) => targets.reduce((n, t) => n + (t.kind === 'street' ? 2 : 1), 0)

export const fmtKB = (b: number) => (b < 1_000_000 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1_000_000).toFixed(1).replace('.', ',')} MB`)

export function useGeoProgress() {
  const [p, setP] = useState<GeoProgress>({ done: 0, total: 0, failed: 0 })
  useEffect(() => onGeoProgress(setP), [])
  return p
}

/**
 * "Adressen auf die Karte setzen": asks first, because it sends many requests to OpenStreetMap
 * (whose servers are run by volunteers). What is loaded is kept for everyone, so it is only needed
 * once per place.
 */
export function LoadAllDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc } = useApp()
  const geoVersion = useGeoVersion()
  const progress = useGeoProgress()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const missing = useMemo(() => (open ? missingPlaces(doc) : []), [open, doc, geoVersion])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stats = useMemo(() => geoStats(), [geoVersion, open])
  const requests = requestsFor(missing)
  // Nominatim allows one request per second
  const minutes = Math.max(1, Math.round((requests * 1.5) / 60))
  const count = (k: GeoKind) => missing.filter((t) => t.kind === k).length
  const running = progress.total > 0
  const parts = [
    [count('country'), tr('common.countries')],
    [count('city'), tr('common.places')],
    [count('street'), tr('geo.streets')],
    [count('house'), tr('geo.houses')],
  ].filter(([n]) => n) as [number, string][]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr('common.addresses-on-map')}</DialogTitle>
          <DialogDescription>
            {tr('geo.load-about')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm">
          <p className="text-muted-foreground">
            {tr('geo.on-device', { x: stats.n - stats.missing, bytes: fmtKB(stats.bytes) })}
            {stats.missing > 0 && tr('geo.n-not-found', { missing: stats.missing })}
          </p>
          {running ? (
            <div className="grid gap-2">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader className="size-4 animate-spin" /> {tr('geo.done-of', { done: progress.done, total: progress.total })}
                {progress.current && ` · ${progress.current}`}
                {progress.failed > 0 && ` · ${tr('geo.n-failed', { n: progress.failed })}`}
              </p>
            </div>
          ) : missing.length ? (
            <>
              <p>
                {tr('geo.missing')} <span className="font-medium">{parts.map(([n, l]) => `${n} ${l}`).join(', ')}</span>.
              </p>
              <p className="rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                {tr('geo.requests', { requests, n: minutes })}
              </p>
            </>
          ) : (
            <p>{tr('geo.all-there')}</p>
          )}
        </div>
        <DialogFooter>
          {running ? (
            <Button variant="outline" onClick={cancelGeoLoading}>
              {tr('common.cancel')}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {tr('common.close')}
              </Button>
              {missing.length > 0 && (
                <Button disabled={!navigator.onLine} onClick={() => void loadPlaces(missing)}>
                  {navigator.onLine ? tr('geo.load-n', { n: missing.length }) : tr('common.offline')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
