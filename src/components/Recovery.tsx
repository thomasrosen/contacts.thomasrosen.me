import { TriangleAlert, CloudDownload, Download, FileJson, Loader, LogOut, RefreshCw, Users } from '@/components/icons'
import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { endSplash } from '@/lib/splash'
import { downloadJson, downloadVcf, downloadYjs } from '@/model/backup'
import { hasUnsentFiles } from '@/model/mediaText'
import { getRoots } from '@/model/schema'
import { currentSync, reloadFromServer, signOutAndWipe, waitForSync } from '@/model/sync'
import { DownloadChanges, UnsentList, unsentTitle, useUnsent } from './Unsent'

const newFormat = (doc: Y.Doc) => getRoots(doc).things.size > 0

/** Backup buttons, the lossless one first (it can be imported again, also into a newer format). */
export function BackupButtons({ doc }: { doc: Y.Doc | undefined }) {
  if (!doc) return null
  return (
    <div className="grid gap-1.5">
      <Button variant="secondary" className="justify-start" onClick={() => downloadYjs(doc)}>
        <Download /> Komplett-Backup (.yjs) <span className="ml-auto text-xs text-muted-foreground">empfohlen</span>
      </Button>
      {newFormat(doc) && (
        <Button variant="secondary" className="justify-start" onClick={() => downloadVcf(doc)}>
          <Users /> Alle als vCard <span className="ml-auto text-xs text-muted-foreground">für andere Apps</span>
        </Button>
      )}
      <Button variant="secondary" className="justify-start" onClick={() => downloadJson(doc)}>
        <FileJson /> JSON <span className="ml-auto text-xs text-muted-foreground">lesbar</span>
      </Button>
    </div>
  )
}

export type ResetMode = 'reload' | 'logout'

/**
 * "Load fresh from the server" or "sign out": first tries to sync. If that fails, it says so and
 * offers backups before anything is deleted.
 */
export function ResetDialog({ mode, open, onOpenChange }: { mode: ResetMode; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [phase, setPhase] = useState<'ask' | 'syncing' | 'unsynced' | 'working'>('ask')
  const doc = currentSync()?.doc
  const { list, inBook } = useUnsent(open && phase === 'unsynced')
  const title = mode === 'reload' ? 'Daten neu vom Server laden?' : 'Abmelden?'
  const run = async (force = false) => {
    if (!force) {
      setPhase('syncing')
      const ok = (await waitForSync()) && !hasUnsentFiles()
      if (!ok) return setPhase('unsynced')
    }
    setPhase('working')
    if (mode === 'reload') await reloadFromServer()
    else await signOutAndWipe()
    location.reload()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setPhase('ask')
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {mode === 'reload'
              ? 'Die Kopie auf diesem Gerät wird gelöscht und frisch vom Server geladen. Du bleibst angemeldet.'
              : 'Alle Daten werden von diesem Gerät gelöscht. Auf dem Server bleibt alles erhalten.'}
          </DialogDescription>
        </DialogHeader>
        {phase === 'unsynced' && (
          <div className="grid gap-3">
            <p className="flex gap-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {list?.length ? `${unsentTitle(list)}. Sie sind nur auf diesem Gerät und gehen dabei verloren.` : 'Der Server ist nicht erreichbar. Was nur auf diesem Gerät ist, geht dabei verloren.'}
            </p>
            {!!list?.length && <UnsentList list={list} className="max-h-[28dvh]" />}
            {inBook && doc && <DownloadChanges doc={doc} />}
            <BackupButtons doc={doc} />
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          {phase === 'unsynced' ? (
            <Button variant="destructive" onClick={() => run(true)}>
              Trotzdem fortfahren
            </Button>
          ) : (
            <Button variant={mode === 'logout' ? 'destructive' : 'default'} disabled={phase === 'syncing' || phase === 'working'} onClick={() => run()}>
              {phase === 'syncing' ? <Loader className="animate-spin" /> : mode === 'reload' ? <CloudDownload /> : <LogOut />}
              {phase === 'syncing' ? 'Synchronisiere…' : mode === 'reload' ? 'Neu laden' : 'Abmelden und lokal löschen'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Buttons that must be reachable from every problem screen. */
export function RecoveryActions({ showBackups = true }: { showBackups?: boolean }) {
  const [mode, setMode] = useState<ResetMode | null>(null)
  const doc = currentSync()?.doc
  return (
    <div className="grid w-full max-w-80 gap-2">
      <Button onClick={() => location.reload()}>
        <RefreshCw /> Seite neu laden
      </Button>
      <Button variant="secondary" onClick={() => setMode('reload')}>
        <CloudDownload /> Daten neu vom Server laden
      </Button>
      <Button variant="secondary" onClick={() => setMode('logout')}>
        <LogOut /> Abmelden und neu starten
      </Button>
      {showBackups && doc && (
        <details className="mt-2 text-left text-sm">
          <summary className="cursor-pointer text-muted-foreground">Backup dieses Geräts herunterladen</summary>
          <div className="mt-2">
            <BackupButtons doc={doc} />
          </div>
        </details>
      )}
      <ResetDialog mode={mode ?? 'reload'} open={!!mode} onOpenChange={(o) => !o && setMode(null)} />
    </div>
  )
}

/** Catches crashes anywhere in the app and offers the way out instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    endSplash()
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-muted/30 p-6 text-center">
        <TriangleAlert className="size-8 text-amber-600" />
        <p className="font-medium">Da ist etwas schiefgegangen</p>
        <p className="max-w-96 text-sm break-words text-muted-foreground">{this.state.error.message}</p>
        <RecoveryActions />
      </div>
    )
  }
}
