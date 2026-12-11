import {
  ChevronsUpDown,
  CloudOff,
  Database,
  Download,
  FileJson,
  FileUp,
  Loader2,
  LogOut,
  RefreshCw,
  Tags,
  Upload,
  Users,
  Wifi,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { addPhoto, getThing, uid } from '@/model/ops'
import { hasPendingPhotos, resizePhoto, storePhoto } from '@/model/photos'
import { listBackups, signOutAndWipe, storageInfo, type BackupInfo, type StorageInfo } from '@/model/sync'
import { download, exportVCards, importVCards } from '@/model/vcard'
import { fmtTime } from './Fields'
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

/** Small sync indicator; click for details (last sync, problems, reconnect). */
export function SyncStatus({ presence }: { presence: PresenceState[] }) {
  const { provider, status: info } = useApp()
  const { status, synced, online } = useSyncStatus()
  const pending = hasPendingPhotos()
  const label = online && synced ? 'Synchron' : online ? 'Synchronisiere…' : 'Offline'
  return (
    <Popover>
      <PopoverTrigger className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-sidebar-accent">
        {online && synced ? (
          <Wifi className="size-3.5 text-green-600" />
        ) : online ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <CloudOff className="size-3.5 text-amber-600" />
        )}
        <span>{label}</span>
        <span className="ml-auto">
          <PresenceDots who={presence} />
        </span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 text-sm">
        <p className="font-medium">{online ? (synced ? 'Mit dem Server synchronisiert' : 'Synchronisiere gerade…') : 'Keine Verbindung zum Server'}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Zuletzt synchronisiert: {info.lastSyncAt ? fmtTime(info.lastSyncAt) : 'noch nie'}
        </p>
        {!online && (
          <p className="mt-2 text-xs text-muted-foreground">
            Alle Änderungen werden auf diesem Gerät gespeichert und übertragen, sobald wieder eine Verbindung besteht
            {status === 'connecting' ? ' (versuche zu verbinden)' : ''}.
          </p>
        )}
        {pending && <p className="mt-2 text-xs text-amber-700">Es warten noch Fotos auf das Hochladen.</p>}
        {presence.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">Gerade online: {presence.map((p) => p.user?.name).join(', ')}</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="mt-3 w-full"
          onClick={() => {
            provider.disconnect()
            provider.connect()
          }}
        >
          <RefreshCw /> Neu verbinden
        </Button>
      </PopoverContent>
    </Popover>
  )
}

/** Large user button at the bottom of the list: settings, import/export, sign out. */
export function UserMenu({ onMessage }: { onMessage: (m: string) => void }) {
  const { doc, user, selection, accessKey, openCategories } = useApp()
  const vcfRef = useRef<HTMLInputElement>(null)
  const yjsRef = useRef<HTMLInputElement>(null)
  const [serverOpen, setServerOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const selectedIds = selection.kind === 'things' ? selection.ids : []

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-sidebar-accent">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            {user.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{user}</span>
            <span className="block truncate text-[11px] text-muted-foreground">Einstellungen · Abmelden</span>
          </span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="font-normal text-muted-foreground">
              Angemeldet als <span className="font-medium text-foreground">{user}</span>
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={openCategories}>
            <Tags /> Kategorien verwalten…
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Upload /> Importieren
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60">
              <DropdownMenuItem onClick={() => vcfRef.current?.click()}>
                <Users /> vCard-Datei (.vcf)…
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => yjsRef.current?.click()}>
                <FileUp /> Backup-Datei (.yjs)…
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download /> Exportieren
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-60">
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
              <DropdownMenuItem onClick={() => download(`kontakte-${today()}.yjs`, Y.encodeStateAsUpdate(doc) as Uint8Array<ArrayBuffer>, 'application/octet-stream')}>
                <Download /> Komplett-Backup (.yjs)
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => setServerOpen(true)}>
            <Database /> Server-Backups & Speicher…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setLogoutOpen(true)}>
            <LogOut /> Abmelden
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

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
              addPhoto(doc, user, getThing(doc, personId)!, id)
            } catch {
              /* ignore unreadable photos */
            }
          }
          onMessage(`Import: ${res.created} neu, ${res.updated} ergänzt`)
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
          onMessage('Backup zusammengeführt')
        }}
      />
      <ServerDialog open={serverOpen} onOpenChange={setServerOpen} accessKey={accessKey} />
      <LogoutDialog open={logoutOpen} onOpenChange={setLogoutOpen} />
    </>
  )
}

function LogoutDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { online } = useSyncStatus()
  const [busy, setBusy] = useState(false)
  const risky = !online || hasPendingPhotos()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Abmelden?</DialogTitle>
          <DialogDescription>Alle Daten werden von diesem Gerät gelöscht. Auf dem Server bleibt alles erhalten.</DialogDescription>
        </DialogHeader>
        {risky && (
          <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
            {online ? 'Es werden noch Fotos hochgeladen.' : 'Du bist offline.'} Noch nicht übertragene Änderungen gehen verloren.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await signOutAndWipe()
              location.reload()
            }}
          >
            Abmelden und lokal löschen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
              <span>{fmtTime(b.createdAt)}</span>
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
