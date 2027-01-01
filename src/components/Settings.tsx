import { GlassButton } from '@/components/glass/GlassButton'
import { OwnLabelsDialog } from './OwnLabels'
import { ChangelogDialog } from './Changelog'
import { TextsDialog } from './TextsDialog'
import { LanguageItem } from './LanguageSettings'
import { locale, number, tr } from '@/i18n'
import { Areas, AtSign, Languages, Tag, Baby, Blocks, BookUser, Brain, Bell, Briefcase, Cable, CalendarDays, Check, CircleHelp, CloudDownload, CloudOff, Code, Database, Download, ExternalLink, FileJson, FileUp, Flask, HardDrive, History, Key, Loader, LocateFixed, LogOut, Map as MapIcon, MapPinned, Sparkles, Tags, TriangleAlert, Upload, User, Users, Wifi } from '@/components/icons'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { openServers, ServerSettingsDialog } from './ServerSettings'
import { AreasDialog, openAreas } from './Areas'
import { HelpTitle, MenuHelp } from './Help'
import { isBeforeAreas } from '@/model/areas/move'
import { useUpdates } from './Updates'
import { onServer, serverState } from '@/browser/page'
import { compare } from '@/version'
import * as Y from 'yjs'
import { Dialog, DialogContent, DialogDescription, DialogHeader } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { closeDialogs } from '@/lib/topLayer'
import { useInbox } from '@/model/inboxHere'
import { useSignedOut } from '@/model/signedOut'
import { InboxDialog, openInbox } from './Inbox'
import { cn } from '@/lib/utils'
import { useDocVersion } from '@/hooks/useY'
import { getThing, personSubInfo, resolveWho, whoName } from '@/model/ops'
import { wakeFaceScan } from '@/model/faceScan'
import { pinnedPeople, unpinAll } from '@/model/profilePhoto'
import { setLive, useLive, useMayLive } from '@/hooks/useLiveLocation'
import { useSendingNow } from '@/model/sending'
import { fmtBytes } from '@/lib/bytes'
import { downloadBackup, listBackups, storageInfo, type BackupInfo, type StorageInfo } from '@/model/sync'
import { downloadJson, downloadVcf, downloadYjs } from '@/model/backup'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { PlacesImportDialog } from './PlacesImport'
import { VCardImportDialog } from './VCardImport'
import { fmtTime } from './Fields'
import { AiDialog } from './Ai'
import { AiPlayground } from './AiPlayground'
import { AiConnectDialog, ApiKeyEnding, ApiKeysDialog } from './ApiKeys'
import { AppleSyncDialog, type AppleSync } from './AppleSync'
import { ResetDialog, type ResetMode } from './Recovery'
import { LoadAllDialog } from './GeoDialogs'
import { ThingAvatar } from './ThingAvatar'
import { OnlineDialog, OnlineItem } from './Online'
import { SyncDialog } from './SyncOverview'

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

/** Everything the app suggests to tidy up, new versions, and where somebody is signed out. Its number stands only here, never at the button of the menu. */
function InboxItem() {
  const { any } = useUpdates(), n = useInbox().length + useSignedOut().length + (any ? 1 : 0)
  return (
    <MenuItem onClick={openInbox}>
      <Bell /> {tr('inbox.title')}
      {n > 0 && <span className="ml-auto min-w-5 rounded-full bg-[#ff3b30] px-1.5 text-center text-xs/5 font-medium text-white tabular-nums">{number(n)}</span>}
    </MenuItem>
  )
}

const onServerState = (f: () => void) => onServer('state', f)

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

/** The connection and everything that still has to be sent (address book, files, texts, pictures), in one word. */
export function useSyncState(): { is: 'offline' | 'stuck' | 'busy' | 'done'; label: string } {
  const { synced, online } = useSyncStatus()
  const { files, stuck, other } = useSendingNow(), [out] = useSignedOut()
  const state = useSyncExternalStore(onServerState, serverState)
  // not offline: one of the two has to be updated
  if (state?.peers.some((p) => p.version && compare(p.version) !== 'fits')) return { is: 'stuck', label: tr('settings.update-needed') }
  if (!online) return { is: 'offline', label: tr('common.offline') }
  if (out) return { is: 'stuck', label: tr('servers.signed-out', { name: out.name }) }
  if (stuck) return { is: 'stuck', label: tr('settings.n-files-stuck', { n: number(stuck) }) }
  if (files) return { is: 'busy', label: tr('settings.n-files-uploading', { n: number(files) }) }
  return synced && !other ? { is: 'done', label: tr('settings.synced') } : { is: 'busy', label: tr('common.syncing') }
}

/** Opens the overview of what is being sent; says how it stands. */
function SyncItem({ onClick }: { onClick: () => void }) {
  const { is, label } = useSyncState()
  return (
    <MenuItem onClick={onClick}>
      {is === 'done' ? <Wifi className="text-green-600 dark:text-green-400" /> : is === 'busy' ? <Loader className="animate-spin" /> : is === 'stuck' ? <TriangleAlert className="text-amber-600" /> : <CloudOff className="text-amber-600" />}
      {label}
    </MenuItem>
  )
}

/** The same on the edge of the own picture. */
function SyncBadge() {
  const { is, label } = useSyncState()
  const Icon = { offline: CloudOff, stuck: TriangleAlert, busy: Loader, done: Check }[is]
  return (
    <span className={cn('absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full text-white ring-2 ring-sidebar', is === 'done' ? 'bg-[#34C759]' : is === 'busy' ? 'bg-[#0a84ff]' : 'bg-amber-600')} title={label} aria-label={label}>
      <Icon className={cn('size-2.5', is === 'busy' && 'animate-spin')} bold />
    </span>
  )
}

/** Whether this device writes down where it is, as addresses of one's own person. */
function LiveLocationItem() {
  const { doc, user } = useApp(), { on, denied } = useLive()
  if (!useMayLive(doc, user)) return null
  return (
    <MenuItem role="menuitemcheckbox" aria-checked={on} closeOnClick={false} onClick={() => setLive(!on)}>
      <LocateFixed />
      <span className="min-w-0 flex-1">
        {tr('common.live-location')}
        <span className="block text-xs text-muted-foreground">{on && denied ? tr('common.location-denied') : tr('settings.live-location-hint')}</span>
      </span>
      <Switch checked={on} tabIndex={-1} aria-hidden className="pointer-events-none data-checked:bg-[#34C759] dark:data-checked:bg-[#30D158]" />
    </MenuItem>
  )
}

/** Round button with your own picture, left of the search: settings, import/export, sign out. */
export function UserMenu({ onMessage, className }: { onMessage: (m: string) => void; className?: string }) {
  const { doc, user, selection, select, openCategories, openRoles, openGenerations, openSocialServices, switchUser } = useApp()
  const myId = resolveWho(doc, user)
  const me = getThing(doc, myId)
  const myName = whoName(doc, user)
  const mySub = me && personSubInfo(doc, myId, me)
  const showMe = () => select({ kind: 'things', ids: [myId] })
  const vcfRef = useRef<HTMLInputElement>(null)
  const yjsRef = useRef<HTMLInputElement>(null)
  const [serverOpen, setServerOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [onlineOpen, setOnlineOpen] = useState(false)
  const [placesOpen, setPlacesOpen] = useState(false)
  const [mapsOpen, setMapsOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [keyId, setKeyId] = useState<string>()
  const [playOpen, setPlayOpen] = useState(false)
  const [textsOpen, setTextsOpen] = useState(false)
  const [changelogOpen, setChangelogOpen] = useState(false)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [appleSync, setAppleSync] = useState<AppleSync | null>(null)
  const [reset, setReset] = useState<ResetMode | null>(null)
  const [importReq, setImportReq] = useState<ImportRequest | null>(null)
  const selectedIds = selection.kind === 'things' ? selection.ids : []

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<GlassButton />} className={className} title={tr('settings.title', { name: myName })}>
          <ThingAvatar thing={me} size={40} />
          <SyncBadge />
        </DropdownMenuTrigger>
        {/* whatever is chosen here opens instead of a dialog that is open */}
        <DropdownMenuContent align="start" className="w-72" onClickCapture={(e) => (e.target as Element).closest('[data-slot=menu-item]:not([data-help-line])') && closeDialogs()}>
          <MenuItem className="gap-3" title={tr('settings.own-profile')} disabled={!me} onClick={showMe}>
            <ThingAvatar thing={me} size={44} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{myName}</span>
              {mySub && <span className="block truncate text-xs text-muted-foreground">{mySub}</span>}
            </span>
          </MenuItem>
          <MenuSeparator />
          <SyncItem onClick={() => setSyncOpen(true)} />
          <OnlineItem onClick={() => setOnlineOpen(true)} />
          <InboxItem />
          <MenuItem onClick={() => openServers()}>
            <HardDrive /> {tr('servers.window')}
          </MenuItem>
          <MenuItem onClick={() => openAreas()}>
            <Areas /> {tr('areas.title')}
          </MenuItem>
          <LiveLocationItem />
          <LanguageItem />
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>
              <Tags /> {tr('common.categories')}
            </MenuSubTrigger>
            <MenuSubContent className="w-64">
              <MenuItem onClick={() => openCategories()}>
                <Tags /> {tr('common.categories')}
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
              <MenuHelp id="labels" />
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
              <MenuHelp id="import-export" />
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
              <MenuHelp id="import-export" />
            </MenuSubContent>
          </MenuSub>
          <MenuItem onClick={() => setConnectOpen(true)}>
            <Cable /> {tr('settings.connect-ai')}
          </MenuItem>
          <MenuSub>
            <MenuSubTrigger>
              <Code /> {tr('settings.developer')}
            </MenuSubTrigger>
            <MenuSubContent className="w-72">
              <MenuItem onClick={switchUser}>
                <User /> {tr('settings.switch-person')}
              </MenuItem>
              <MenuItem onClick={() => setAiOpen(true)}>
                <Brain /> {tr('settings.ai')}
              </MenuItem>
              <AutoPhotosItem />
              <MenuSeparator />
              <MenuItem render={<a href="/components/" target="_blank" rel="noreferrer" />}>
                <Blocks /> {tr('settings.components')}
              </MenuItem>
              <MenuItem onClick={() => setChangelogOpen(true)}>
                <History /> {tr('changelog.title')}
              </MenuItem>
              <MenuItem onClick={() => setTextsOpen(true)}>
                <Languages /> {tr('settings.texts')}
              </MenuItem>
              <MenuItem onClick={() => setPlayOpen(true)}>
                <Flask /> {tr('settings.ai-playground')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setKeyId(undefined)
                  setKeysOpen(true)
                }}
              >
                <Key /> {tr('apiKeys.title')}
              </MenuItem>
              <MenuItem render={<a href="https://github.com/thomasrosen/contacts.thomasrosen.me" target="_blank" rel="noreferrer" />}>
                <ExternalLink /> {tr('common.github')}
              </MenuItem>
            </MenuSubContent>
          </MenuSub>
          <MenuSeparator />
          <MenuItem variant="destructive" onClick={() => setReset('logout')}>
            <LogOut /> {tr('settings.sign-out')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem onClick={() => select({ kind: 'help', id: '' })}>
            <CircleHelp /> {tr('help.title')}
          </MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SyncDialog open={syncOpen} onOpenChange={setSyncOpen} />
      <OnlineDialog open={onlineOpen} onOpenChange={setOnlineOpen} />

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
          const update = new Uint8Array(await f.arrayBuffer()), look = new Y.Doc()
          Y.applyUpdate(look, update)
          // from before there were areas: laid over what is here it would be in no area, and nobody would get it
          const old = isBeforeAreas(look)
          look.destroy()
          if (old) return onMessage(tr('settings.backup-old'))
          Y.applyUpdate(doc, update)
          onMessage(tr('settings.backup-merged'))
        }}
      />
      {importReq && <VCardImportDialog request={importReq} onClose={() => setImportReq(null)} onDone={onMessage} />}
      {placesOpen && <PlacesImportDialog onClose={() => setPlacesOpen(false)} onDone={onMessage} />}
      <AiDialog open={aiOpen} onOpenChange={setAiOpen} />
      <AiConnectDialog open={connectOpen} onOpenChange={setConnectOpen} />
      <ApiKeysDialog open={keysOpen} onOpenChange={setKeysOpen} first={keyId} />
      <ApiKeyEnding
        onRenew={(id) => {
          setKeyId(id)
          setKeysOpen(true)
        }}
      />
      <AiPlayground open={playOpen} onOpenChange={setPlayOpen} />
      <ServerSettingsDialog />
      <AreasDialog />
      <ChangelogDialog open={changelogOpen} onOpenChange={setChangelogOpen} />
      <TextsDialog open={textsOpen} onOpenChange={setTextsOpen} />
      <OwnLabelsDialog open={labelsOpen} onOpenChange={setLabelsOpen} />
      <LoadAllDialog open={mapsOpen} onOpenChange={setMapsOpen} />
      <ServerDialog open={serverOpen} onOpenChange={setServerOpen} />
      <InboxDialog />
      <AppleSyncDialog which={appleSync} onClose={() => setAppleSync(null)} doc={doc} user={myId} />
      <ResetDialog mode={reset ?? 'logout'} open={!!reset} onOpenChange={(o) => !o && setReset(null)} />
    </>
  )
}

function ServerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setError('')
    Promise.all([storageInfo(), listBackups()])
      .then(([i, b]) => {
        setInfo(i)
        setBackups(b)
      })
      .catch((e) => setError(String(e.message ?? e)))
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <HelpTitle id="servers">{tr('settings.server-backups-title')}</HelpTitle>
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
            <button
              key={b.id}
              className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-muted"
              onClick={() => void downloadBackup(b).catch((e: Error) => setError(e.message))}
            >
              <span>{fmtTime(b.createdAt)}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {fmtBytes(b.size)} <Download className="size-3.5" />
              </span>
            </button>
          ))}
          {info && !backups.length && <p className="text-muted-foreground">{tr('settings.no-backups')}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
