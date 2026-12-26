import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { CircleCheck } from '@/components/icons'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { installUpdate, searchUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { currentSync } from '@/model/sync'
import { keepAll } from '@/model/unsent'
import { LoadingScreen, ProgressBar } from './LoadingScreen'
import { useRecording } from './doc/add'
import { DownloadChanges, UnsentList, unsentTitle, useUnsent } from './Unsent'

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
 * It lists what the server doesn't have yet. That stays on this device and is sent after the update;
 * before the page reloads it is checked that all of it is stored (`keepAll`). Only where the browser
 * can't store it, the dialog says that it would be lost.
 */
export function UpdatePrompt() {
  const { phase, snoozed, wanted, ...bytes } = useAppUpdate()
  const [unsafe, setUnsafe] = useState(false)
  // a recording is only stored once it is finished
  const recording = useRecording((r) => !!r.state)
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
    if (phase !== 'ready' || recording) return
    let alive = true
    void keepAll().then((kept) => {
      if (!alive) return
      if (kept) return installUpdate()
      useAppUpdate.setState({ wanted: false, snoozed: false })
      setUnsafe(true)
    })
    return () => void (alive = false)
  }, [wanted, phase, recording])

  const [forced, setForced] = useState(false)
  const force = () => {
    setForced(true)
    installUpdate()
  }
  const later = () => {
    setUnsafe(false)
    useAppUpdate.setState({ snoozed: true })
  }

  const open = (loading || phase === 'ready' || phase === 'failed') && !snoozed && !recording
  const { list, online, inBook } = useUnsent(open && !wanted && !forced), waiting = !!list?.length, doc = currentSync()?.doc

  if (recording) return null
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
    <DialogPrimitive.Root open={open} onOpenChange={() => {}} modal disablePointerDismissal>
      <DialogPortal>
        <DialogOverlay className="z-[100] bg-black/25 supports-backdrop-filter:backdrop-blur-[3px]" />
        <DialogPrimitive.Popup
          role="alertdialog"
          className="fixed top-1/2 left-1/2 z-[100] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-5 overflow-y-auto rounded-3xl bg-popover px-6 pt-8 pb-6 text-center text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-90 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <img src="/icon.svg" alt="" className="size-20 shrink-0" />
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
          {waiting ? (
            <div className="flex w-full flex-col gap-2">
              <p className="font-medium">{unsentTitle(list)}</p>
              <p className="text-sm text-muted-foreground">
                {unsafe
                  ? 'Dieses Gerät kann sie nicht speichern. Beim Aktualisieren gehen sie verloren.'
                  : online
                    ? 'Nichts geht verloren: Sie sind auf diesem Gerät gespeichert und werden nach dem Update übertragen.'
                    : 'Nichts geht verloren: Sie sind auf diesem Gerät gespeichert und werden übertragen, sobald der Server erreichbar ist.'}
              </p>
              <UnsentList list={list} className="max-h-[32dvh]" />
              {inBook && doc && <DownloadChanges doc={doc} />}
            </div>
          ) : (
            list &&
            online && (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <CircleCheck className="size-4" /> Alles übertragen
              </p>
            )
          )}
          <div className="flex w-full flex-col gap-2">
            <Button size="lg" className="h-12 w-full text-base" onClick={() => (phase === 'failed' ? void searchUpdate(true) : unsafe ? force() : useAppUpdate.setState({ wanted: true }))}>
              {phase === 'failed' ? 'Nochmal versuchen' : unsafe ? 'Trotzdem aktualisieren' : 'Jetzt aktualisieren'}
            </Button>
            <Button size="lg" variant="ghost" className="h-11 w-full text-base" onClick={later}>
              Später
            </Button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}
