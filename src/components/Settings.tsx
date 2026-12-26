import { AtSign, Baby, Blocks, BookUser, Brain, Briefcase, Building, CalendarDays, Check, CloudDownload, CloudOff, Code, Database, Download, ExternalLink, FileJson, FileUp, Flask, IdCard, Loader, LogOut, Map as MapIcon, MapPinned, Network, RefreshCw, ScanFace, ScanSearch, Sparkles, Tags, Upload, User, Users, Wifi } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { KinshipCleanupDialog } from './KinshipCleanup'
import { OrgCleanupDialog } from './OrgCleanup'
import { cn } from '@/lib/utils'
import { onlinePeople, useDocVersion, type PresenceState } from '@/hooks/useY'
import { getThing, personSubInfo, resolveWho, whoName } from '@/model/ops'
import { pendingFiles, useMediaVersion } from '@/model/mediaStore'
import { scanAllFaces, seeAll, stopFaceScan, stopSeeing, useFaceScan, wakeFaceScan } from '@/model/faceScan'
import { searchUpdate, updateProgress, useAppUpdate } from '@/model/appUpdate'
import { pinnedPeople, unpinAll } from '@/model/profilePhoto'
import { hasPendingPhotos } from '@/model/photos'
import { fmtBytes } from '@/lib/bytes'
import { listBackups, ROOM, storageInfo, type BackupInfo, type StorageInfo } from '@/model/sync'
import { downloadJson, downloadVcf, downloadYjs } from '@/model/backup'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { PlacesImportDialog } from './PlacesImport'
import { VCardImportDialog } from './VCardImport'
import { fmtTime } from './Fields'
import { AiDialog } from './Ai'
import { AiPlayground } from './AiPlayground'
import { AppleSyncDialog, type AppleSync } from './AppleSync'
import { ResetDialog, type ResetMode } from './Recovery'
import { LoadAllDialog } from './GeoDialogs'
import { ThingAvatar } from './ThingAvatar'
import { onlineList, PresenceDots } from './PresenceDots'

/** Looks for people in all photos; shows how far it is, a click stops it. */
function FaceScanItem() {
  const run = useFaceScan((s) => s.run)
  return (
    <MenuItem closeOnClick={false} onClick={run ? stopFaceScan : scanAllFaces} title={run ? 'Anhalten' : undefined}>
      {run ? <Loader className="animate-spin" /> : <ScanFace />} Personen auf Fotos finden
      {run && (
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {run.done}/{run.total}
        </span>
      )}
    </MenuItem>
  )
}

/** Finds what is on all photos and written there, for the search. */
function SeeAllItem() {
  const run = useFaceScan((s) => s.see)
  return (
    <MenuItem closeOnClick={false} onClick={run ? stopSeeing : seeAll} title={run ? 'Anhalten' : undefined}>
      {run ? <Loader className="animate-spin" /> : <ScanSearch />} Inhalt auf Fotos finden
      {run && (
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {run.done}/{run.total}
        </span>
      )}
    </MenuItem>
  )
}

/** Lets go of the profile pictures somebody chose, all at once. Not there when there are none. */
function AutoPhotosItem() {
  const { doc } = useApp()
  useDocVersion(doc)
  const n = pinnedPeople(doc).length
  if (!n) return null
  return (
    <MenuItem onClick={() => {
        if (!confirm(`${n} ${n === 1 ? 'festgelegtes Profilbild' : 'festgelegte Profilbilder'} freigeben? Danach wird das beste Foto automatisch gewählt. Die Fotos bleiben.`)) return
        unpinAll(doc)
        wakeFaceScan()
      }}>
      <Sparkles /> Profilbilder automatisch wählen
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{n}</span>
    </MenuItem>
  )
}

/** Looks for a new version of the app, says what it found and installs it. */
export function UpdateItem() {
  const { phase, found, ...bytes } = useAppUpdate()
  const there = phase === 'ready' || phase === 'downloading'
  const note = phase === 'downloading' ? `${Math.round(updateProgress({ phase, ...bytes }) * 100)} %` : phase === 'failed' ? 'Nicht geladen' : found === 'current' ? 'Aktuell' : found === 'offline' ? 'Offline' : ''
  return (
    <MenuItem closeOnClick={there} onClick={() => (there ? useAppUpdate.setState({ snoozed: false }) : void searchUpdate(true))}>
      {phase === 'checking' ? <Loader className="animate-spin" /> : there ? <Download className="text-blue-600 dark:text-blue-400" /> : <RefreshCw />}
      {phase === 'checking' ? 'Suche nach Update…' : there ? 'Update installieren' : 'Nach Update suchen'}
      {note && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{note}</span>}
    </MenuItem>
  )
}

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


/** Short state of the connection, with its icon (green when everything is on the server). */
export function SyncLabel({ className }: { className?: string }) {
  const { synced, online } = useSyncStatus()
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {online && synced ? (
        <Wifi className="size-3 text-green-600 dark:text-green-400" />
      ) : online ? (
        <Loader className="size-3 animate-spin" />
      ) : (
        <CloudOff className="size-3 text-amber-600" />
      )}
      {online && synced ? 'Synchron' : online ? 'Synchronisiere…' : 'Offline'}
    </span>
  )
}

/** The same on the edge of the own picture. */
function SyncBadge() {
  const { synced, online } = useSyncStatus()
  useMediaVersion()
  const files = pendingFiles()
  const Icon = !online ? CloudOff : synced && !files ? Check : Loader
  const label = !online ? 'Offline' : files ? `${files} ${files === 1 ? 'Datei wird' : 'Dateien werden'} hochgeladen` : synced ? 'Synchron' : 'Synchronisiere…'
  return (
    <span className={cn('absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full text-white ring-2 ring-sidebar', !online ? 'bg-amber-600' : synced && !files ? 'bg-[#34C759]' : 'bg-[#0a84ff]')} title={label} aria-label={label}>
      <Icon className={cn('size-2.5', Icon === Loader && 'animate-spin')} bold />
    </span>
  )
}

/** Details of the sync (last sync, problems, who is online, reconnect); in the settings menu. */
export function SyncDetails({ presence }: { presence: PresenceState[] }) {
  const { provider, doc, status: info } = useApp()
  const people = onlinePeople(doc, presence)
  const { status, synced, online } = useSyncStatus()
  useMediaVersion()
  const pending = hasPendingPhotos(), files = pendingFiles()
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
      {files > 0 && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          {files} {files === 1 ? 'Datei wird' : 'Dateien werden'} hochgeladen.
        </p>
      )}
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
export function UserMenu({ presence, onMessage, className }: { presence: PresenceState[]; onMessage: (m: string) => void; className?: string }) {
  const { doc, user, selection, select, accessKey, openCategories, openRoles, openGenerations, openPlaceCategories, openSocialServices, switchUser } = useApp()
  const myId = resolveWho(doc, user)
  const me = getThing(doc, myId)
  const myName = whoName(doc, user)
  const mySub = me && personSubInfo(doc, myId, me)
  const showMe = () => select({ kind: 'things', ids: [myId] })
  const vcfRef = useRef<HTMLInputElement>(null)
  const yjsRef = useRef<HTMLInputElement>(null)
  const [serverOpen, setServerOpen] = useState(false)
  const [placesOpen, setPlacesOpen] = useState(false)
  const [mapsOpen, setMapsOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [playOpen, setPlayOpen] = useState(false)
  const [appleSync, setAppleSync] = useState<AppleSync | null>(null)
  const [kinOpen, setKinOpen] = useState(false)
  const [orgCleanupOpen, setOrgCleanupOpen] = useState(false)
  const [reset, setReset] = useState<ResetMode | null>(null)
  const [importReq, setImportReq] = useState<ImportRequest | null>(null)
  const selectedIds = selection.kind === 'things' ? selection.ids : []

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn('relative flex shrink-0 items-center justify-center rounded-full', className)} title={`${myName} · Einstellungen`}>
          <ThingAvatar thing={me} size={40} />
          <SyncBadge />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <MenuItem className="gap-3" title="Eigenes Profil öffnen" disabled={!me} onClick={showMe}>
            <ThingAvatar thing={me} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{myName}</span>
              {mySub && <span className="block truncate text-xs text-muted-foreground">{mySub}</span>}
            </span>
          </MenuItem>
          {me && (
            <MenuItem onClick={showMe}>
              <IdCard /> Person anschauen
            </MenuItem>
          )}
          <MenuItem onClick={switchUser}>
            <User /> Person wechseln
          </MenuItem>
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>
              <SyncLabel className="gap-2 [&_svg]:size-4!" />
            </MenuSubTrigger>
            <MenuSubContent className="w-72 p-3 text-sm">
              <SyncDetails presence={presence} />
            </MenuSubContent>
          </MenuSub>
          <UpdateItem />
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>
              <Tags /> Kategorien
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuItem onClick={openCategories}>
                <Tags /> Kategorien
              </MenuItem>
              <MenuItem onClick={() => openPlaceCategories()}>
                <MapPinned /> Ortskategorien
              </MenuItem>
              <MenuItem onClick={openRoles}>
                <Briefcase /> Rollen
              </MenuItem>
              <MenuItem onClick={openGenerations}>
                <Baby /> Generationen
              </MenuItem>
              <MenuItem onClick={openSocialServices}>
                <AtSign /> Vorlagen für Online-Profile
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <Upload /> Importieren
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuGroup>
                <MenuLabel>Aus einer Datei</MenuLabel>
                <MenuItem onClick={() => vcfRef.current?.click()}>
                  <Users /> vCard (.vcf)…
                </MenuItem>
                <MenuItem onClick={() => setPlacesOpen(true)}>
                  <MapPinned /> Orte aus Google Maps…
                </MenuItem>
                <MenuItem onClick={() => yjsRef.current?.click()}>
                  <FileUp /> Backup (.yjs)…
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuLabel>Laden</MenuLabel>
                <MenuItem onClick={() => setMapsOpen(true)}>
                  <MapIcon /> Adressen auf die Karte setzen…
                </MenuItem>
                <MenuItem onClick={() => setReset('reload')}>
                  <CloudDownload /> Daten neu vom Server…
                </MenuItem>
              </MenuGroup>
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <Download /> Exportieren
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuGroup>
                <MenuLabel>Auf iPhone und Mac</MenuLabel>
                <MenuItem onClick={() => setAppleSync('contacts')}>
                  <BookUser />
                  <span>
                    Kontakte abonnieren…
                    <span className="block text-xs text-muted-foreground">in Apples Kontakte-App</span>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => setAppleSync('calendar')}>
                  <CalendarDays />
                  <span>
                    Termine abonnieren…
                    <span className="block text-xs text-muted-foreground">in Apples Kalender-App</span>
                  </span>
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuLabel>Als Datei</MenuLabel>
                <MenuItem onClick={() => downloadVcf(doc)}>
                  <Users /> Alle als vCard
                </MenuItem>
                {selectedIds.length > 0 && (
                  <MenuItem onClick={() => downloadVcf(doc, selectedIds)}>
                    <Users /> Auswahl als vCard ({selectedIds.length})
                  </MenuItem>
                )}
                <MenuItem onClick={() => downloadJson(doc)}>
                  <FileJson /> JSON (lesbar)
                </MenuItem>
                <MenuItem onClick={() => downloadYjs(doc)}>
                  <Download /> Komplett-Backup (.yjs)
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem onClick={() => setServerOpen(true)}>
                <Database /> Server-Backups & Speicher…
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuItem onClick={() => setAiOpen(true)}>
            <Brain /> KI…
          </MenuItem>
          <MenuSub>
            <MenuSubTrigger>
              <Code /> Entwickler-Tools
            </MenuSubTrigger>
            <MenuSubContent>
              <MenuItem render={<a href="/components/" target="_blank" rel="noreferrer" />}>
                <Blocks /> Components
              </MenuItem>
              <MenuItem onClick={() => setPlayOpen(true)}>
                <Flask /> AI-Playground…
              </MenuItem>
              <MenuItem render={<a href="https://github.com/thomasrosen/contacts.thomasrosen.me" target="_blank" rel="noreferrer" />}>
                <ExternalLink /> GitHub
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSeparator />
          <MenuGroup>
            <MenuLabel>Aufräumen</MenuLabel>
            <MenuItem onClick={() => setKinOpen(true)}>
              <Network /> Verwandtschaften
            </MenuItem>
            <MenuItem onClick={() => setOrgCleanupOpen(true)}>
              <Building /> Organisationen
            </MenuItem>
            <FaceScanItem />
            <SeeAllItem />
            <AutoPhotosItem />
          </MenuGroup>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => setReset('logout')}>
            <LogOut /> Abmelden
          </MenuItem>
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
      {placesOpen && <PlacesImportDialog onClose={() => setPlacesOpen(false)} onDone={onMessage} />}
      <AiDialog open={aiOpen} onOpenChange={setAiOpen} />
      <AiPlayground open={playOpen} onOpenChange={setPlayOpen} />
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
              {fmtBytes(info.databaseBytes)} von {fmtBytes(info.limitBytes)} belegt · Daten {fmtBytes(info.document)} · {info.photos.n} Profilbilder (
              {fmtBytes(info.photos.bytes)}) · {info.backups.n} Backups ({fmtBytes(info.backups.bytes)})
              {info.media && ` · Bibliothek ${info.media.n.toLocaleString('de')} Dateien (${fmtBytes(info.media.bytes)})`}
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
