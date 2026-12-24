import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { hasPendingFiles } from '@/model/mediaStore'
import { currentSync, waitForSync } from '@/model/sync'
import { BackupButtons } from './Recovery'

const HOUR = 60 * 60 * 1000

/**
 * Shows a large modal dialog in the middle of the screen when a new version of the app is ready.
 * Nothing else can be used until a choice is made: Escape and clicks outside do nothing.
 * "Später" hides it; it comes back after an hour or on the next page load.
 * The app checks for new versions on load, every hour and when the tab becomes visible again.
 * Before updating it makes sure everything is synced; if not, it stays open and offers backups.
 */
export function UpdatePrompt() {
  const [snoozed, setSnoozed] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [unsynced, setUnsynced] = useState(false)
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => {
        if (navigator.onLine && reg.installing == null) void reg.update().catch(() => {})
      }
      setInterval(check, HOUR)
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
    },
  })

  useEffect(() => {
    if (!snoozed) return
    const t = setTimeout(() => setSnoozed(false), HOUR)
    return () => clearTimeout(t)
  }, [snoozed])

  const update = async (force = false) => {
    setUpdating(true)
    if (!force && !((await waitForSync()) && !hasPendingFiles())) {
      setUpdating(false)
      setUnsynced(true)
      return
    }
    setUnsynced(false)
    void updateServiceWorker(true)
  }

  const later = () => {
    setUnsynced(false)
    setSnoozed(true)
  }

  return (
    // Only the buttons close it: onOpenChange ignores Escape and clicks on the backdrop.
    <DialogPrimitive.Root open={needRefresh && !snoozed} onOpenChange={() => {}} modal disablePointerDismissal>
      <DialogPortal>
        <DialogOverlay className="z-[100] bg-black/25 supports-backdrop-filter:backdrop-blur-[3px]" />
        <DialogPrimitive.Popup
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-[100] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-5 overflow-y-auto rounded-3xl bg-popover px-6 pt-8 pb-6 text-center text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-90 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          {unsynced ? (
            <>
              <div className="flex size-16 items-center justify-center rounded-full bg-amber-500/15 text-amber-600">
                <AlertTriangle className="size-8" />
              </div>
              <div className="flex flex-col gap-2">
                <DialogTitle className="text-2xl font-semibold">Erst synchronisieren</DialogTitle>
                <DialogDescription className="text-base">
                  Der Server ist gerade nicht erreichbar{hasPendingFiles() ? ' und es warten noch Fotos' : ''}. Damit beim Aktualisieren nichts verloren geht,
                  lade am besten vorher ein Backup herunter – oder warte, bis du wieder online bist.
                </DialogDescription>
              </div>
              <p className="text-xs text-muted-foreground">Das Komplett-Backup (.yjs) lässt sich jederzeit wieder importieren, auch in neuere Versionen.</p>
              <div className="w-full text-left">
                <BackupButtons doc={currentSync()?.doc} />
              </div>
              <div className="flex w-full flex-col gap-2">
                <Button size="lg" variant="destructive" className="h-12 w-full text-base" onClick={() => void update(true)}>
                  Trotzdem aktualisieren
                </Button>
                <Button size="lg" variant="ghost" className="h-11 w-full text-base" onClick={later}>
                  Später
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                <RefreshCw className={updating ? 'size-8 animate-spin' : 'size-8'} />
              </div>
              <div className="flex flex-col gap-2">
                <DialogTitle className="text-2xl font-semibold">Neue Version verfügbar</DialogTitle>
                <DialogDescription className="text-base">Die App wurde aktualisiert. Jetzt neu laden, um die neue Version zu verwenden?</DialogDescription>
              </div>
              <div className="flex w-full flex-col gap-2">
                <Button size="lg" className="h-12 w-full text-base" disabled={updating} onClick={() => void update()}>
                  {updating ? 'Synchronisiere…' : 'Jetzt aktualisieren'}
                </Button>
                <Button size="lg" variant="ghost" className="h-11 w-full text-base" disabled={updating} onClick={later}>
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
