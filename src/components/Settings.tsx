import {
  AtSign,
  Baby,
  Briefcase,
  CalendarPlus,
  MapPinned,
  MapPinPlus,
  UserPlus,
  BookUser,
  CalendarDays,
  CloudDownload,
  CloudOff,
  Database,
  Download,
  FileJson,
  FileUp, IdCard,
  Loader2,
  LogOut,
  Map as MapIcon,
  RefreshCw,
  Tags,
  Upload,
  UserRound,
  Users,
  Wifi,
  Network, Building2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { useApp } from '@/context'
import { KinshipCleanupDialog } from './KinshipCleanup'
import { OrgCleanupDialog } from './OrgCleanup'
import { cn } from '@/lib/utils'
import { onlinePeople, type PresenceState } from '@/hooks/useY'
import { createThing, getThing, personSubInfo, resolveWho, whoName } from '@/model/ops'
import { createEvent } from '@/model/events'
import { KIND } from '@/model/schema'
import { hasPendingPhotos } from '@/model/photos'
import { listBackups, ROOM, storageInfo, type BackupInfo, type StorageInfo } from '@/model/sync'
import { downloadJson, downloadVcf, downloadYjs } from '@/model/backup'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { PlaceAddDialog } from './PlaceAdd'
import { PlacesImportDialog } from './PlacesImport'
import { VCardImportDialog } from './VCardImport'
import { fmtTime } from './Fields'
import { AppleSyncDialog, type AppleSync } from './AppleSync'
import { ResetDialog, type ResetMode } from './Recovery'
import { LoadAllDialog } from './GeoDialogs'
import { ThingAvatar } from './ThingAvatar'
import { onlineList, PresenceDots } from './PresenceDots'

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

const fmtBytes = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

/** Short state of the connection, with its icon (green when everything is on the server). */
export function SyncLabel({ className }: { className?: string }) {
  const { synced, online } = useSyncStatus()
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {online && synced ? (
        <Wifi className="size-3 text-green-600 dark:text-green-400" />
      ) : online ? (
        <Loader2 className="size-3 animate-spin" />
      ) : (
        <CloudOff className="size-3 text-amber-600" />
      )}
      {online && synced ? 'Synchron' : online ? 'Synchronisiere…' : 'Offline'}
    </span>
  )
}

/** Details of the sync (last sync, problems, who is online, reconnect); shown when the title is tapped. */
export function SyncDetails({ presence }: { presence: PresenceState[] }) {
  const { provider, doc, status: info } = useApp()
  const people = onlinePeople(doc, presence)
  const { status, synced, online } = useSyncStatus()
  const pending = hasPendingPhotos()
  return (
    <>
      <p className="font-medium">{online ? (synced ? 'Mit dem Server synchronisiert' : 'Synchronisiere gerade…') : 'Keine Verbindung zum Server'}</p>
      <p className="mt-1 text-xs text-muted-foreground">Zuletzt synchronisiert: {info.lastSyncAt ? fmtTime(info.lastSyncAt) : 'noch nie'}</p>
      {!online && (
        <p className="mt-2 text-xs text-muted-foreground">
          Alle Änderungen werden auf diesem Gerät gespeichert und übertragen, sobald wieder eine Verbindung besteht
          {status === 'connecting' ? ' (versuche zu verbinden)' : ''}.
        </p>
      )}
      {pending && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Es warten noch Fotos auf das Hochladen.</p>}
      {people.length > 0 && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <PresenceDots who={presence} /> Gerade online: {onlineList(people)}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        className="mt-3 w-full"
        onClick={() => {
          provider.disconnect()
          provider.connect()
        }}
      >
        <RefreshCw /> Neu verbinden
      </Button>
    </>
  )
}

/** Round button with your own picture, top left of the header: settings, import/export, sign out. */
export function UserMenu({ onMessage, className }: { onMessage: (m: string) => void; className?: string }) {
  const { doc, user, selection, select, accessKey, openCategories, openRoles, openGenerations, openPlaceCategories, openSocialServices, switchUser, setView } = useApp()
  const myId = resolveWho(doc, user)
  const me = getThing(doc, myId)
  const myName = whoName(doc, user)
  const mySub = me && personSubInfo(doc, myId, me)
  const showMe = () => select({ kind: 'things', ids: [myId] })
  const vcfRef = useRef<HTMLInputElement>(null)
  const yjsRef = useRef<HTMLInputElement>(null)
  const [serverOpen, setServerOpen] = useState(false)
  const [placeOpen, setPlaceOpen] = useState(false)
  const [placesOpen, setPlacesOpen] = useState(false)
  const [mapsOpen, setMapsOpen] = useState(false)
  const [appleSync, setAppleSync] = useState<AppleSync | null>(null)
  const [kinOpen, setKinOpen] = useState(false)
  const [orgCleanupOpen, setOrgCleanupOpen] = useState(false)
  const [reset, setReset] = useState<ResetMode | null>(null)
  const [importReq, setImportReq] = useState<ImportRequest | null>(null)
  const addThing = (kind: string) => {
    // a filtered list would not show it
    setView('all')
    select({ kind: 'things', ids: [createThing(doc, user, kind)] })
  }
  const selectedIds = selection.kind === 'things' ? selection.ids : []

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn('flex shrink-0 items-center justify-center rounded-full', className)} title={`${myName} · Einstellungen`}>
          <ThingAvatar thing={me} size={40} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuItem className="gap-3 py-2" title="Eigenes Profil öffnen" disabled={!me} onClick={showMe}>
            <ThingAvatar thing={me} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{myName}</span>
              {mySub && <span className="block truncate text-xs text-muted-foreground">{mySub}</span>}
            </span>
          </DropdownMenuItem>
          {me && (
            <DropdownMenuItem onClick={showMe}>
              <IdCard /> Person anschauen
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={switchUser}>
            <UserRound /> Person wechseln
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Tags /> Kategorien
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuItem onClick={openCategories}>
                <Tags /> Kategorien
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openPlaceCategories()}>
                <MapPinned /> Ortskategorien
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openRoles}>
                <Briefcase /> Rollen
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openGenerations}>
                <Baby /> Generationen
              </DropdownMenuItem>
              <DropdownMenuItem onClick={openSocialServices}>
                <AtSign /> Vorlagen für Online-Profile
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Upload /> Importieren
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              {/* for what belongs to nobody yet; everything else is added where it is connected */}
              <DropdownMenuGroup>
                <DropdownMenuLabel>Hinzufügen</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => addThing(KIND.person)}>
                  <UserPlus /> Person
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => addThing(KIND.org)}>
                  <Building2 /> Organisation
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => select({ kind: 'event', id: createEvent(doc, user) })}>
                  <CalendarPlus /> Termin
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPlaceOpen(true)}>
                  <MapPinPlus /> Ort…
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Aus einer Datei</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => vcfRef.current?.click()}>
                  <Users /> vCard (.vcf)…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPlacesOpen(true)}>
                  <MapPinned /> Orte aus Google Maps…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => yjsRef.current?.click()}>
                  <FileUp /> Backup (.yjs)…
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Laden</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setMapsOpen(true)}>
                  <MapIcon /> Karten für alle Adressen…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setReset('reload')}>
                  <CloudDownload /> Daten neu vom Server…
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Download /> Exportieren
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Auf iPhone und Mac</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setAppleSync('contacts')}>
                  <BookUser />
                  <span>
                    Kontakte abonnieren…
                    <span className="block text-xs text-muted-foreground">in Apples Kontakte-App</span>
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAppleSync('calendar')}>
                  <CalendarDays />
                  <span>
                    Termine abonnieren…
                    <span className="block text-xs text-muted-foreground">in Apples Kalender-App</span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Als Datei</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => downloadVcf(doc)}>
                  <Users /> Alle als vCard
                </DropdownMenuItem>
                {selectedIds.length > 0 && (
                  <DropdownMenuItem onClick={() => downloadVcf(doc, selectedIds)}>
                    <Users /> Auswahl als vCard ({selectedIds.length})
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => downloadJson(doc)}>
                  <FileJson /> JSON (lesbar)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => downloadYjs(doc)}>
                  <Download /> Komplett-Backup (.yjs)
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setServerOpen(true)}>
                <Database /> Server-Backups & Speicher…
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Aufräumen</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => setKinOpen(true)}>
              <Network /> Verwandtschaften
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setOrgCleanupOpen(true)}>
              <Building2 /> Organisationen
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setReset('logout')}>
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
          const req = await readVCards(doc, [f])
          if (typeof req === 'string') onMessage(req)
          else setImportReq(req)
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
      {importReq && <VCardImportDialog request={importReq} onClose={() => setImportReq(null)} onDone={onMessage} />}
      {placeOpen && <PlaceAddDialog onClose={() => setPlaceOpen(false)} />}
      {placesOpen && <PlacesImportDialog onClose={() => setPlacesOpen(false)} onDone={onMessage} />}
      <LoadAllDialog open={mapsOpen} onOpenChange={setMapsOpen} />
      <ServerDialog open={serverOpen} onOpenChange={setServerOpen} accessKey={accessKey} />
      <OrgCleanupDialog open={orgCleanupOpen} onOpenChange={setOrgCleanupOpen} />
      <KinshipCleanupDialog open={kinOpen} onOpenChange={setKinOpen} />
      <AppleSyncDialog which={appleSync} onClose={() => setAppleSync(null)} doc={doc} user={myId} />
      <ResetDialog mode={reset ?? 'logout'} open={!!reset} onOpenChange={(o) => !o && setReset(null)} />
    </>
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
              {info.geo && ` · ${info.geo.n} Kartenorte (${fmtBytes(info.geo.bytes)})`}
            </p>
          </div>
        )}
        <p className="text-sm font-medium">Backups</p>
        <div className="grid max-h-64 gap-1 overflow-y-auto text-sm">
          {backups.map((b) => (
            <a
              key={b.id}
              className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-muted"
              href={`/parties/address-book/${ROOM}/backups/${b.id}?key=${encodeURIComponent(accessKey)}`}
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
