import { tr } from '@/i18n'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { CircleCheck } from '@/components/icons'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { fmtBytes } from '@/lib/bytes'
import { cn } from '@/lib/utils'
import { installUpdate, searchUpdate, takeUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { currentSync } from '@/model/sync'
import { keepAll } from '@/model/unsent'
import { compare } from '@/version'
import { onServer, serverState, serverTrouble } from '@/browser/page'
import { ReleaseNotes } from './Changelog'
import { LoadingScreen, ProgressBar } from './LoadingScreen'
import { TopFade } from './TopFade'
import { useRecording } from './doc/add'
import { useInboxOpen } from './Inbox'
import { NewAppRow, useNews, useUpdates } from './Updates'
import { DownloadChanges, UnsentList, unsentTitle, useUnsent } from './Unsent'

const HOUR = 60 * 60 * 1000

/** „2,1 von 4,8 MB“, once it is known how much there is. */
const Amount = () => {
  const { loaded, total } = useAppUpdate()
  return <span className="text-sm text-muted-foreground tabular-nums">{total ? tr('common.n-of', { a: fmtBytes(Math.min(loaded, total)), b: fmtBytes(total) }) : '\u00a0'}</span>
}

/** Behind head and buttons: the colour of the dialog, which runs out into what scrolls. */
const Ground = ({ from }: { from: 'top' | 'bottom' }) => (
  <>
    <div aria-hidden className={cn('absolute -inset-x-6 -z-1 bg-(--ground)', from === 'top' ? 'top-0 bottom-6' : 'top-6 bottom-0')} />
    <TopFade from={from} className={cn('-inset-x-6 -z-1 h-6', from === 'top' ? 'top-auto bottom-0' : 'top-0 bottom-auto')} />
  </>
)

/**
 * Shows a large modal dialog in the middle of the screen as soon as a new version of the app or of the
 * server on this computer is found, with a bar while the app is downloaded. One button takes both.
 * Nothing else can be used until a choice is made: Escape and clicks outside do nothing. "Später" hides
 * it; it comes back after an hour or on the next page load (or from the settings). Taken, the loading screen stands over everything until the new version runs.
 * What is new comes from the server, as this version can't know it.
 * It lists what the server doesn't have yet. That stays on this device and is sent after the update;
 * before the page reloads it is checked that all of it is stored (`keepAll`). Only where the browser
 * can't store it, the dialog says that it would be lost.
 */
export function UpdatePrompt() {
  const { phase, snoozed, wanted, ...bytes } = useAppUpdate()
  const [unsafe, setUnsafe] = useState(false)
  // a recording is only stored once it is finished
  const recording = useRecording((r) => !!r.state)
  // the server was updated already: nothing is exchanged with it until the app is too
  useEffect(() => {
    let last = 0
    return onServer('state', () => {
      if (Date.now() - last < 60_000 || !serverState()?.peers.some((p) => p.version && compare(p.version) === 'newer')) return
      last = Date.now()
      void searchUpdate()
    })
  }, [])
  const there = useUpdates(), loading = phase === 'downloading'
  // nothing but the server: there is no telling how far it is
  const progress = phase === 'idle' ? 1 : updateProgress({ phase, ...bytes })

  useEffect(() => {
    if (!snoozed) return
    const t = setTimeout(() => useAppUpdate.setState({ snoozed: false }), HOUR)
    return () => clearTimeout(t)
  }, [snoozed])

  // taken: goes on by itself once everything is downloaded
  useEffect(() => {
    if (wanted !== true) return
    if (phase === 'failed') return useAppUpdate.setState({ wanted: false, snoozed: false })
    if (!(phase === 'ready' || (phase === 'idle' && there.server)) || recording) return
    let alive = true
    // without the server of this browser nobody could say what is stored; what was changed is written down when the page closes
    void (serverTrouble() ? Promise.resolve(true) : keepAll()).then((kept) => {
      if (!alive) return
      if (kept) return void installUpdate()
      useAppUpdate.setState({ wanted: false, snoozed: false })
      setUnsafe(true)
    })
    return () => void (alive = false)
  }, [wanted, phase, recording, there.server])

  const [forced, setForced] = useState(false)
  const force = () => {
    setForced(true)
    void installUpdate()
  }
  const later = () => {
    setUnsafe(false)
    useAppUpdate.setState({ snoozed: true })
  }

  // there it stands in the list; only what goes wrong is still said here
  const listed = useInboxOpen() && !unsafe
  const open = !listed && (there.app || there.server || phase === 'failed') && !snoozed && !recording
  const { list, online, inBook } = useUnsent(open && !wanted && !forced), waiting = !!list?.length, doc = currentSync()?.doc

  const news = useNews(open && !wanted && !forced)

  if (recording) return null
  if (wanted || (forced && phase !== 'failed'))
    return (
      <div className="relative z-[100]">
        <LoadingScreen progress={progress} label={tr('update.title')}>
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
          className="fixed top-(--free-y) left-1/2 z-[100] flex max-h-(--free-h) w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl bg-popover text-center [--ground:var(--popover)] text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-90 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          {/* all of it scrolls, below head and buttons, which stay where they are; on a very low screen the head scrolls along */}
          <div className="flex min-h-0 w-full flex-col items-center gap-5 overflow-y-auto overscroll-contain px-6">
            <div className="relative z-1 flex w-full shrink-0 flex-col items-center gap-5 pt-8 pb-1 [@media(min-height:32rem)]:sticky [@media(min-height:32rem)]:top-0">
              <Ground from="top" />
              <img src="/icon.svg" alt="" className="size-20 shrink-0" />
              <div className="flex flex-col gap-2">
                <DialogTitle className="text-2xl font-semibold">{phase === 'failed' ? tr('update.failed') : tr('update.available')}</DialogTitle>
                <DialogDescription className="text-base">{phase === 'failed' ? tr('update.interrupted') : tr('update.about')}</DialogDescription>
              </div>
              {loading && (
                <div className="grid justify-items-center gap-2 text-muted-foreground">
                  <ProgressBar progress={progress} label={tr('update.title')} />
                  <Amount />
                </div>
              )}
              {there.shell && phase !== 'failed' && !unsafe && (
                <div className="w-full shrink-0 overflow-hidden rounded-2xl bg-muted text-left">
                  <NewAppRow />
                </div>
              )}
            </div>
            {news.map((r) => (
              <ReleaseNotes key={r.version} release={r} className="w-full shrink-0 bg-muted select-text" />
            ))}
            {waiting ? (
              <div className="flex w-full flex-col gap-2">
                <p className="font-medium">{unsentTitle(list)}</p>
                <p className="text-sm text-muted-foreground">
                  {unsafe
                    ? tr('update.unsafe')
                    : online
                      ? tr('update.safe-online')
                      : tr('update.safe-offline')}
                </p>
                <UnsentList list={list} className="shrink-0" />
                {inBook && doc && <DownloadChanges doc={doc} />}
              </div>
            ) : (
              list &&
              online && (
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <CircleCheck className="size-4" /> {tr('update.all-sent')}
                </p>
              )
            )}
            <div className="sticky bottom-0 z-1 mt-auto flex w-full shrink-0 flex-col gap-2 pt-1 pb-6">
              <Ground from="bottom" />
              <Button size="lg" className="h-12 w-full text-base" onClick={() => (phase === 'failed' ? void searchUpdate(true) : unsafe ? force() : void takeUpdate())}>
                {phase === 'failed' ? tr('common.retry') : unsafe ? tr('update.update-anyway') : tr('update.now')}
              </Button>
              <Button size="lg" variant="ghost" className="h-11 w-full text-base" onClick={later}>
                {tr('update.later')}
              </Button>
            </div>
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}
