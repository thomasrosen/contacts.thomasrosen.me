import { RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from '@/components/ui/button'

const HOUR = 60 * 60 * 1000

/**
 * Shows a small banner when a new version of the app is ready.
 * "Später" hides it; it comes back after an hour or on the next page load.
 * The app checks for new versions on load, every hour and when the tab becomes visible again.
 */
export function UpdatePrompt() {
  const [snoozed, setSnoozed] = useState(false)
  const [updating, setUpdating] = useState(false)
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

  if (!needRefresh || snoozed) return null
  return (
    <div className="fixed inset-x-0 bottom-4 z-[100] flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
      <div role="alert" className="flex w-full max-w-md items-center gap-3 rounded-2xl bg-foreground py-2.5 pr-2.5 pl-4 text-background shadow-lg">
        <RefreshCw className="size-4 shrink-0" />
        <p className="flex-1 text-sm">
          <span className="font-medium">Neue Version verfügbar.</span> Jetzt aktualisieren?
        </p>
        <Button
          size="sm"
          variant="secondary"
          disabled={updating}
          onClick={() => {
            setUpdating(true)
            void updateServiceWorker(true)
          }}
        >
          {updating ? 'Lädt…' : 'Aktualisieren'}
        </Button>
        <Button size="icon-sm" variant="ghost" className="text-background hover:bg-background/10 hover:text-background" title="Später" onClick={() => setSnoozed(true)}>
          <X />
        </Button>
      </div>
    </div>
  )
}
