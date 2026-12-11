import { CloudOff, Database, Download, FileJson, FileUp, Loader2, PanelLeft, PanelRight, Upload, Users, Wifi } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useSidebar } from '@/components/ui/sidebar'
import { LeftSidebarCtx, useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { addPhoto, uid } from '@/model/ops'
import { resizePhoto, storePhoto } from '@/model/photos'
import { getRoots } from '@/model/schema'
import { listBackups, storageInfo, type BackupInfo, type StorageInfo } from '@/model/sync'
import { download, exportVCards, importVCards } from '@/model/vcard'
import { PresenceDots } from './PresenceDots'

export type Status = 'connecting' | 'connected' | 'disconnected'

export function useSyncStatus() {
  const { provider } = useApp()
  const [status, setStatus] = useState<Status>(provider.wsconnected ? 'connected' : 'connecting')
  const [synced, setSynced] = useState(provider.synced)
  useEffect(() => {
    const onStatus = ({ status }: { status: Status }) => setStatus(status)
    const onSync = (s: boolean) => setSynced(s)
    provider.on('status', onStatus)
    provider.on('sync', onSync)
    return () => {
      provider.off('status', onStatus)
      provider.off('sync', onSync)
    }
  }, [provider])
  return { status, synced, online: status === 'connected' }
}

const today = () => new Date().toISOString().slice(0, 10)
const fmtBytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

export function Header({ presence }: { presence: PresenceState[] }) {
  const { doc, user, selection, accessKey } = useApp()
  const { toggle: toggleLeft } = useContext(LeftSidebarCtx)
  const { toggleSidebar: toggleRight } = useSidebar()
  const { status, synced, online } = useSyncStatus()
  const vcfRef = useRef<HTMLInputElement>(null)
  const yjsRef = useRef<HTMLInputElement>(null)
  const [serverOpen, setServerOpen] = useState(false)
  const [message, setMessage] = useState('')
  const selectedIds = selection.kind === 'persons' ? selection.ids : []

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(t)
  }, [message])

  const statusEl =
    online && synced ? (
      <span className="flex items-center gap-1.5 text-xs text-green-700" title="Mit dem Server synchronisiert">
        <Wifi className="size-4" /> <span className="hidden sm:inline">Synchron</span>
      </span>
    ) : online ? (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> <span className="hidden sm:inline">Synchronisiere…</span>
      </span>
    ) : (
      <span
        className="flex items-center gap-1.5 text-xs text-amber-700"
        title={`Offline${status === 'connecting' ? ' – versuche zu verbinden' : ''}. Änderungen werden lokal gespeichert und später übertragen.`}
      >
        <CloudOff className="size-4" /> <span className="hidden sm:inline">Offline</span>
      </span>
    )

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
      <Button variant="ghost" size="icon-sm" title="Kontaktliste ein-/ausblenden (⌘B)" onClick={toggleLeft}>
        <PanelLeft />
      </Button>
      <h1 className="text-sm font-semibold">Netzwerk</h1>
      {statusEl}
      {message && <span className="truncate text-xs text-muted-foreground">{message}</span>}

      <div className="ml-auto flex items-center gap-1.5">
        <PresenceDots who={presence} />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <Upload /> <span className="hidden sm:inline">Import</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onClick={() => vcfRef.current?.click()}>
              <Users /> vCard-Datei (.vcf)…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => yjsRef.current?.click()}>
              <FileUp /> Backup-Datei (.yjs)…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <Download /> <span className="hidden sm:inline">Export</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onClick={() => download(`kontakte-${today()}.vcf`, exportVCards(doc), 'text/vcard')}>
              <Users /> Alle als vCard
            </DropdownMenuItem>
            {selectedIds.length > 0 && (
              <DropdownMenuItem onClick={() => download(`auswahl-${today()}.vcf`, exportVCards(doc, selectedIds), 'text/vcard')}>
                <Users /> Auswahl als vCard ({selectedIds.length})
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => download(`kontakte-${today()}.json`, JSON.stringify(doc.toJSON(), null, 2), 'application/json')}>
              <FileJson /> JSON (lesbar)
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => download(`kontakte-${today()}.yjs`, Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>, 'application/octet-stream')}
            >
              <Download /> Komplett-Backup (.yjs)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setServerOpen(true)}>
              <Database /> Server-Backups & Speicher…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-sm" title="Details ein-/ausblenden (⌘I)" onClick={toggleRight}>
          <PanelRight />
        </Button>
      </div>

      <input
        ref={vcfRef}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const res = importVCards(doc, user, await f.text())
          for (const { personId, blob } of res.photos) {
            try {
              const id = uid()
              await storePhoto(id, await resizePhoto(blob))
              addPhoto(doc, user, getRoots(doc).persons.get(personId)!, id)
            } catch {
              /* ignore unreadable photos */
            }
          }
          setMessage(`${res.created} neu, ${res.updated} ergänzt`)
        }}
      />
      <input
        ref={yjsRef}
        type="file"
        accept=".yjs"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          Y.applyUpdate(doc, new Uint8Array(await f.arrayBuffer()))
          setMessage('Backup zusammengeführt')
        }}
      />
      <ServerDialog open={serverOpen} onOpenChange={setServerOpen} accessKey={accessKey} />
    </header>
  )
}

function ServerDialog({ open, onOpenChange, accessKey }: { open: boolean; onOpenChange: (o: boolean) => void; accessKey: string }) {
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setError('')
    Promise.all([storageInfo(accessKey), listBackups(accessKey)])
      .then(([i, b]) => {
        setInfo(i)
        setBackups(b)
      })
      .catch((e) => setError(String(e.message ?? e)))
  }, [open, accessKey])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Server-Backups & Speicher</DialogTitle>
          <DialogDescription>
            Täglich ein Backup; behalten werden die letzten 7 Tage, 4 Wochen, 12 Monate und je eins pro Jahr. Backups können nicht gelöscht werden.
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{error} – nur online verfügbar.</p>}
        {info && (
          <div className="grid gap-2 text-sm">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${Math.max(1, (info.databaseBytes / info.limitBytes) * 100)}%` }} />
            </div>
            <p className="text-muted-foreground">
              {fmtBytes(info.databaseBytes)} von {fmtBytes(info.limitBytes)} belegt · Daten {fmtBytes(info.document)} · {info.photos.n} Fotos (
              {fmtBytes(info.photos.bytes)}) · {info.backups.n} Backups ({fmtBytes(info.backups.bytes)})
            </p>
          </div>
        )}
        <p className="text-sm font-medium">Backups</p>
        <div className="grid max-h-64 gap-1 overflow-y-auto text-sm">
          {backups.map((b) => (
            <a
              key={b.id}
              className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-muted"
              href={`/parties/address-book/main/backups/${b.id}?key=${encodeURIComponent(accessKey)}`}
              download={`kontakte-backup-${new Date(b.createdAt).toISOString().slice(0, 10)}.yjs`}
            >
              <span>{new Date(b.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {fmtBytes(b.size)} <Download className="size-3.5" />
              </span>
            </a>
          ))}
          {info && !backups.length && <p className="text-muted-foreground">Noch keine Backups.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
