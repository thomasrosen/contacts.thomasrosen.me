import { OwnLabelsDialog } from './OwnLabels'
import { TextsDialog } from './TextsDialog'
import { LanguageItem } from './LanguageSettings'
import { locale, tr } from '@/i18n'
import { AtSign, Baby, Blocks, BookUser, Brain, Briefcase, Building, CalendarDays, Check, CloudDownload, CloudOff, Code, Database, Download, ExternalLink, FileJson, FileUp, Flask, IdCard, Languages, Loader, LogOut, Map as MapIcon, MapPinned, Network, RefreshCw, ScanFace, ScanSearch, Sparkles, Tag, Tags, Upload, User, Users, Wifi } from '@/components/icons'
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
    <MenuItem closeOnClick={false} onClick={run ? stopFaceScan : scanAllFaces} title={run ? tr('settings.stop') : undefined}>
      {run ? <Loader className="animate-spin" /> : <ScanFace />} {tr('settings.find-persons')}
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
    <MenuItem closeOnClick={false} onClick={run ? stopSeeing : seeAll} title={run ? tr('settings.stop') : undefined}>
      {run ? <Loader className="animate-spin" /> : <ScanSearch />} {tr('settings.find-content')}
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
        if (!confirm(tr('settings.auto-pictures-confirm', { n }))) return
        unpinAll(doc)
        wakeFaceScan()
      }}>
      <Sparkles /> {tr('settings.auto-pictures')}
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{n}</span>
    </MenuItem>
  )
}

/** Looks for a new version of the app, says what it found and installs it. */
export function UpdateItem() {
  const { phase, found, ...bytes } = useAppUpdate()
  const there = phase === 'ready' || phase === 'downloading'
  const note = phase === 'downloading' ? `${Math.round(updateProgress({ phase, ...bytes }) * 100)} %` : phase === 'failed' ? tr('settings.update-failed') : found === 'current' ? tr('settings.update-current') : found === 'offline' ? tr('common.offline') : ''
  return (
    <MenuItem closeOnClick={there} onClick={() => (there ? useAppUpdate.setState({ snoozed: false }) : void searchUpdate(true))}>
      {phase === 'checking' ? <Loader className="animate-spin" /> : there ? <Download className="text-blue-600 dark:text-blue-400" /> : <RefreshCw />}
      {phase === 'checking' ? tr('settings.update-searching') : there ? tr('settings.update-install') : tr('settings.update-search')}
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
      {online && synced ? tr('settings.synced') : online ? tr('common.syncing') : tr('common.offline')}
    </span>
  )
}

/** The same on the edge of the own picture. */
function SyncBadge() {
  const { synced, online } = useSyncStatus()
  useMediaVersion()
  const files = pendingFiles()
  const Icon = !online ? CloudOff : synced && !files ? Check : Loader
  const label = !online ? tr('common.offline') : files ? tr('settings.n-files-uploading', { n: files }) : synced ? tr('settings.synced') : tr('common.syncing')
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
      <p className="font-medium">{online ? (synced ? tr('settings.synced-long') : tr('settings.syncing-long')) : tr('settings.no-connection')}</p>
      <p className="mt-1 text-xs text-muted-foreground">{tr('settings.last-synced', { x: info.lastSyncAt ? fmtTime(info.lastSyncAt) : tr('settings.never') })}</p>
      {!online && (
        <p className="mt-2 text-xs text-muted-foreground">
          {tr('settings.offline-about', { x: status === 'connecting' ? tr('settings.trying') : '' })}
        </p>
      )}
      {pending && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{tr('settings.photos-waiting')}</p>}
      {files > 0 && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          {tr('settings.n-files-uploading-dot', { n: files })}
        </p>
      )}
      {people.length > 0 && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <PresenceDots who={presence} /> {tr('settings.online-now', { people: onlineList(people) })}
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
        <RefreshCw /> {tr('settings.reconnect')}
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
  const [textsOpen, setTextsOpen] = useState(false)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [appleSync, setAppleSync] = useState<AppleSync | null>(null)
  const [kinOpen, setKinOpen] = useState(false)
  const [orgCleanupOpen, setOrgCleanupOpen] = useState(false)
  const [reset, setReset] = useState<ResetMode | null>(null)
  const [importReq, setImportReq] = useState<ImportRequest | null>(null)
  const selectedIds = selection.kind === 'things' ? selection.ids : []

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn('relative flex shrink-0 items-center justify-center rounded-full', className)} title={tr('settings.title', { name: myName })}>
          <ThingAvatar thing={me} size={40} />
          <SyncBadge />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <MenuItem className="gap-3" title={tr('settings.own-profile')} disabled={!me} onClick={showMe}>
            <ThingAvatar thing={me} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{myName}</span>
              {mySub && <span className="block truncate text-xs text-muted-foreground">{mySub}</span>}
            </span>
          </MenuItem>
          {me && (
            <MenuItem onClick={showMe}>
              <IdCard /> {tr('settings.view-person')}
            </MenuItem>
          )}
          <MenuItem onClick={switchUser}>
            <User /> {tr('settings.switch-person')}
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
          <LanguageItem />
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>
              <Tags /> {tr('common.categories')}
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuItem onClick={openCategories}>
                <Tags /> {tr('common.categories')}
              </MenuItem>
              <MenuItem onClick={() => openPlaceCategories()}>
                <MapPinned /> {tr('common.place-categories')}
              </MenuItem>
              <MenuItem onClick={openRoles}>
                <Briefcase /> {tr('common.roles')}
              </MenuItem>
              <MenuItem onClick={openGenerations}>
                <Baby /> {tr('common.generations')}
              </MenuItem>
              <MenuItem onClick={() => setLabelsOpen(true)}>
                <Tag /> {tr('ownLabels.title')}
              </MenuItem>
              <MenuItem onClick={openSocialServices}>
                <AtSign /> {tr('common.social-templates')}
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <Upload /> {tr('common.import')}
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuGroup>
                <MenuLabel>{tr('settings.from-file')}</MenuLabel>
                <MenuItem onClick={() => vcfRef.current?.click()}>
                  <Users /> {tr('settings.vcard-file')}
                </MenuItem>
                <MenuItem onClick={() => setPlacesOpen(true)}>
                  <MapPinned /> {tr('settings.google-places')}
                </MenuItem>
                <MenuItem onClick={() => yjsRef.current?.click()}>
                  <FileUp /> {tr('settings.backup-file')}
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuLabel>{tr('common.load')}</MenuLabel>
                <MenuItem onClick={() => setMapsOpen(true)}>
                  <MapIcon /> {tr('settings.addresses-on-map')}
                </MenuItem>
                <MenuItem onClick={() => setReset('reload')}>
                  <CloudDownload /> {tr('settings.data-again')}
                </MenuItem>
              </MenuGroup>
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <Download /> {tr('common.export')}
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuGroup>
                <MenuLabel>{tr('settings.on-iphone')}</MenuLabel>
                <MenuItem onClick={() => setAppleSync('contacts')}>
                  <BookUser />
                  <span>
                    {tr('settings.subscribe-contacts')}
                    <span className="block text-xs text-muted-foreground">{tr('settings.in-apple-contacts')}</span>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => setAppleSync('calendar')}>
                  <CalendarDays />
                  <span>
                    {tr('settings.subscribe-events')}
                    <span className="block text-xs text-muted-foreground">{tr('settings.in-apple-calendar')}</span>
                  </span>
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuGroup>
                <MenuLabel>{tr('settings.as-file')}</MenuLabel>
                <MenuItem onClick={() => downloadVcf(doc)}>
                  <Users /> {tr('common.export-all-vcard')}
                </MenuItem>
                {selectedIds.length > 0 && (
                  <MenuItem onClick={() => downloadVcf(doc, selectedIds)}>
                    <Users /> {tr('settings.selection-vcard', { n: selectedIds.length })}
                  </MenuItem>
                )}
                <MenuItem onClick={() => downloadJson(doc)}>
                  <FileJson /> {tr('settings.json')}
                </MenuItem>
                <MenuItem onClick={() => downloadYjs(doc)}>
                  <Download /> {tr('common.export-backup')}
                </MenuItem>
              </MenuGroup>
              <MenuSeparator />
              <MenuItem onClick={() => setServerOpen(true)}>
                <Database /> {tr('settings.server-backups')}
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuItem onClick={() => setAiOpen(true)}>
            <Brain /> {tr('settings.ai')}
          </MenuItem>
          <MenuSub>
            <MenuSubTrigger>
              <Code /> {tr('settings.developer')}
            </MenuSubTrigger>
            <MenuSubContent>
              <MenuItem render={<a href="/components/" target="_blank" rel="noreferrer" />}>
                <Blocks /> {tr('settings.components')}
              </MenuItem>
              <MenuItem onClick={() => setTextsOpen(true)}>
                <Languages /> {tr('settings.texts')}
              </MenuItem>
              <MenuItem onClick={() => setPlayOpen(true)}>
                <Flask /> {tr('settings.ai-playground')}
              </MenuItem>
              <MenuItem render={<a href="https://github.com/thomasrosen/contacts.thomasrosen.me" target="_blank" rel="noreferrer" />}>
                <ExternalLink /> {tr('common.github')}
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSeparator />
          <MenuGroup>
            <MenuLabel>{tr('settings.clean-up')}</MenuLabel>
            <MenuItem onClick={() => setKinOpen(true)}>
              <Network /> {tr('settings.relatives')}
            </MenuItem>
            <MenuItem onClick={() => setOrgCleanupOpen(true)}>
              <Building /> {tr('common.orgs')}
            </MenuItem>
            <FaceScanItem />
            <SeeAllItem />
            <AutoPhotosItem />
          </MenuGroup>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => setReset('logout')}>
            <LogOut /> {tr('settings.sign-out')}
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
          onMessage(tr('settings.backup-merged'))
        }}
      />
      {importReq && <VCardImportDialog request={importReq} onClose={() => setImportReq(null)} onDone={onMessage} />}
      {placesOpen && <PlacesImportDialog onClose={() => setPlacesOpen(false)} onDone={onMessage} />}
      <AiDialog open={aiOpen} onOpenChange={setAiOpen} />
      <AiPlayground open={playOpen} onOpenChange={setPlayOpen} />
      <TextsDialog open={textsOpen} onOpenChange={setTextsOpen} />
      <OwnLabelsDialog open={labelsOpen} onOpenChange={setLabelsOpen} />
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
          <DialogTitle>{tr('settings.server-backups-title')}</DialogTitle>
          <DialogDescription>
            {tr('settings.backups-about')}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive">{tr('settings.online-only', { error })}</p>}
        {info && (
          <div className="grid gap-2 text-sm">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${Math.max(1, (info.databaseBytes / info.limitBytes) * 100)}%` }} />
            </div>
            <p className="text-muted-foreground">
              {tr('settings.storage', { databaseBytes: fmtBytes(info.databaseBytes), limitBytes: fmtBytes(info.limitBytes), document: fmtBytes(info.document), n: info.photos.n, bytes: fmtBytes(info.photos.bytes), n2: info.backups.n, bytes2: fmtBytes(info.backups.bytes) })}
              {info.media && tr('settings.storage-library', { n: info.media.n.toLocaleString(locale), bytes: fmtBytes(info.media.bytes) })}
              {info.geo && tr('settings.storage-map', { n: info.geo.n, bytes: fmtBytes(info.geo.bytes) })}
            </p>
          </div>
        )}
        <p className="text-sm font-medium">{tr('common.backups')}</p>
        <div className="grid max-h-64 gap-1 overflow-y-auto text-sm">
          {backups.map((b) => (
            <a
              key={b.id}
              className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-muted"
              href={`/parties/address-book/${ROOM}/backups/${b.id}?key=${encodeURIComponent(accessKey)}`}
              download={`${tr('backup.file')}-backup-${new Date(b.createdAt).toISOString().slice(0, 10)}.yjs`}
            >
              <span>{fmtTime(b.createdAt)}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {fmtBytes(b.size)} <Download className="size-3.5" />
              </span>
            </a>
          ))}
          {info && !backups.length && <p className="text-muted-foreground">{tr('settings.no-backups')}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
