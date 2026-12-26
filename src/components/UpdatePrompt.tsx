import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { TriangleAlert } from '@/components/icons'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { installUpdate, searchUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { unsentFiles } from '@/model/mediaText'
import { currentSync, waitForSync } from '@/model/sync'
import { LoadingScreen, ProgressBar } from './LoadingScreen'
import { BackupButtons } from './Recovery'

const HOUR = 60 * 60 * 1000

/** „2,1 von 4,8 MB“, once it is known how much there is. */
const Amount = () => {
  const { loaded, total } = useAppUpdate()
  return <span className="text-sm text-muted-foreground tabular-nums">{total ? `${fmtBytes(Math.min(loaded, total))} von ${fmtBytes(total)}` : '\u00a0'}</span>
}

/**
 * Shows a large modal dialog in the middle of the screen as soon as a new version of the app is found,
 * with a bar while it is downloaded. Nothing else can be used until a choice is made: Escape and
 * clicks outside do nothing. "Später" hides it; it comes back after an hour or on the next page load
 * (or from the settings). Taken, the loading screen stands over everything until the new version runs.
 * Before updating it makes sure everything is synced; if not, it stays open and offers backups.
 */
export function UpdatePrompt() {
  const { phase, snoozed, wanted, ...bytes } = useAppUpdate()
  const [unsynced, setUnsynced] = useState(false)
  const loading = phase === 'downloading', progress = updateProgress({ phase, ...bytes })

  useEffect(() => {
    if (!snoozed) return
    const t = setTimeout(() => useAppUpdate.setState({ snoozed: false }), HOUR)
    return () => clearTimeout(t)
  }, [snoozed])

  // taken: goes on by itself once everything is downloaded
  useEffect(() => {
    if (!wanted) return
    if (phase === 'failed') return useAppUpdate.setState({ wanted: false, snoozed: false })
    if (phase !== 'ready') return
    let alive = true
    void waitForSync().then((synced) => {
      if (!alive) return
      if (synced && !unsentFiles()) return installUpdate()
      useAppUpdate.setState({ wanted: false, snoozed: false })
      setUnsynced(true)
    })
    return () => void (alive = false)
  }, [wanted, phase])

  const [forced, setForced] = useState(false)
  const force = () => {
    setForced(true)
    installUpdate()
  }
  const later = () => {
    setUnsynced(false)
    useAppUpdate.setState({ snoozed: true })
  }

  if (wanted || forced)
    return (
      <div className="relative z-[100]">
        <LoadingScreen progress={progress} label="Update">
          <Amount />
        </LoadingScreen>
      </div>
    )

  return (
    // Only the buttons close it: onOpenChange ignores Escape and clicks on the backdrop.
    <DialogPrimitive.Root open={(loading || phase === 'ready' || phase === 'failed') && !snoozed} onOpenChange={() => {}} modal disablePointerDismissal>
      <DialogPortal>
        <DialogOverlay className="z-[100] bg-black/25 supports-backdrop-filter:backdrop-blur-[3px]" />
        <DialogPrimitive.Popup
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-[100] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-5 overflow-y-auto rounded-3xl bg-popover px-6 pt-8 pb-6 text-center text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-90 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          {unsynced ? (
            <>
              <div className="flex size-16 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
                <TriangleAlert className="size-8" />
              </div>
              <div className="flex flex-col gap-2">
                <DialogTitle className="text-2xl font-semibold">Erst synchronisieren</DialogTitle>
                <DialogDescription className="text-base">
                  Der Server ist gerade nicht erreichbar{unsentFiles() ? ' und es warten noch Fotos' : ''}. Damit beim Aktualisieren nichts verloren geht,
                  lade am besten vorher ein Backup herunter – oder warte, bis du wieder online bist.
                </DialogDescription>
              </div>
              <p className="text-xs text-muted-foreground">Das Komplett-Backup (.yjs) lässt sich jederzeit wieder importieren, auch in neuere Versionen.</p>
              <div className="w-full text-left">
                <BackupButtons doc={currentSync()?.doc} />
              </div>
              <div className="flex w-full flex-col gap-2">
                <Button size="lg" variant="destructive" className="h-12 w-full text-base" onClick={force}>
                  Trotzdem aktualisieren
                </Button>
                <Button size="lg" variant="ghost" className="h-11 w-full text-base" onClick={later}>
                  Später
                </Button>
              </div>
            </>
          ) : (
            <>
              <img src="/icon.svg" alt="" className="size-20" />
              <div className="flex flex-col gap-2">
                <DialogTitle className="text-2xl font-semibold">{phase === 'failed' ? 'Update nicht geladen' : 'Update verfügbar'}</DialogTitle>
                <DialogDescription className="text-base">{phase === 'failed' ? 'Die Verbindung wurde unterbrochen.' : 'Danach startet die App neu.'}</DialogDescription>
              </div>
              {loading && (
                <div className="grid justify-items-center gap-2 text-muted-foreground">
                  <ProgressBar progress={progress} label="Update" />
                  <Amount />
                </div>
              )}
              <div className="flex w-full flex-col gap-2">
                <Button size="lg" className="h-12 w-full text-base" onClick={() => (phase === 'failed' ? void searchUpdate(true) : useAppUpdate.setState({ wanted: true }))}>
                  {phase === 'failed' ? 'Nochmal versuchen' : 'Jetzt aktualisieren'}
                </Button>
                <Button size="lg" variant="ghost" className="h-11 w-full text-base" onClick={later}>
                  Später
                </Button>
              </div>
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}
