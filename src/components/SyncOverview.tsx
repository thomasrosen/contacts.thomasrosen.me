import { number, tr } from '@/i18n'
import { AppWindow, CloudCheck, CloudOff, Download, FileText, RefreshCw, ScanFace, ScanSearch, TriangleAlert, X, type IconType } from '@/components/icons'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { onServer, serverState } from '@/browser/page'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { onlinePeople, type PresenceState } from '@/hooks/useY'
import { fmtBytes } from '@/lib/bytes'
import { updateProgress, useAppUpdate } from '@/model/appUpdate'
import { useFaceScan } from '@/model/faceScan'
import { hasPicture } from '@/model/media'
import { mediaOf, readingFiles, transfers, type Transfer } from '@/model/mediaStore'
import { faultOf, retryAll, useSendingNow } from '@/model/sending'
import { localStorageUse, serverStorageUse, type LocalStorage } from '@/model/storage'
import type { Used } from '@/server/homes'
import { DocIcon } from './doc/DocThumb'
import { Empty } from './Empty'
import { fmtTime } from './Fields'
import { Group } from './Grouped'
import { RowText } from './ListRow'
import { ProgressBar } from './LoadingScreen'
import { Notice } from './Notice'
import { MediaCrop } from './photo/MediaView'
import { onlineList, PresenceDots } from './PresenceDots'
import { Archives, UsedBy } from './Servers'
import { useSyncState } from './Settings'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { StorageUse } from './StorageBar'
import { useUnsent } from './Unsent'

/** so many stand in a list; its title counts all */
const SHOWN = 100

const percent = (part: number) => `${Math.round(part * 100)} %`

/** Something that is not on the server yet, or that the app is doing: how far it is, and why it doesn't work. */
export function SyncRow({ picture, title, sub, part, fault, children }: { picture: ReactNode; title: string; sub?: string; /** below that */ children?: ReactNode; /** 0 to 1: with a bar */ part?: number; fault?: string }) {
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">{picture}</span>
      <RowText title={title} wrap>
        {sub && <span className="block text-xs wrap-anywhere whitespace-pre-line text-muted-foreground tabular-nums">{sub}</span>}
        {children}
        {part !== undefined && (
          <span className="mt-2 mb-1 block text-blue-600 dark:text-blue-400">
            <ProgressBar wide progress={part} label={title} />
          </span>
        )}
        {fault && (
          <span className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-px size-3.5 shrink-0" /> {fault}
          </span>
        )}
      </RowText>
    </div>
  )
}

const stateOf = (t: Transfer) =>
  t.stage === 'preview' ? tr('syncOverview.preview') : t.stage === 'waiting' ? (t.fault ? tr('syncOverview.retrying') : tr('syncOverview.waiting')) : t.part >= 0.99 ? tr('syncOverview.storing') : percent(t.part)

function FileRow({ t }: { t: Transfer }) {
  const m = mediaOf(t.id)
  return (
    <SyncRow
      picture={m ? hasPicture(m) ? <MediaCrop m={m} size={40} className="size-full" /> : <DocIcon m={m} className="size-5" /> : <FileText className="size-5" />}
      title={t.name}
      sub={`${fmtBytes(t.size)} · ${stateOf(t)}`}
      part={t.stage === 'preview' ? 1 : t.part}
      fault={t.stage === 'waiting' ? t.fault : undefined}
    />
  )
}

/** What the app does besides: loading an update, looking through photos. */
function useRunning() {
  const { phase, ...bytes } = useAppUpdate()
  const faces = useFaceScan((s) => s.run), see = useFaceScan((s) => s.see)
  const scan = (title: string, icon: IconType, run: { done: number; total: number } | null | undefined) => (run ? [{ title, icon, sub: `${run.done} / ${run.total}`, part: run.total ? run.done / run.total : 0 }] : [])
  const loaded = updateProgress({ phase, ...bytes })
  return [
    ...(phase === 'downloading' ? [{ title: tr('syncOverview.app-update'), icon: Download, sub: percent(loaded), part: loaded }] : []),
    ...scan(tr('syncOverview.find-people'), ScanFace, faces),
    ...scan(tr('syncOverview.find-content'), ScanSearch, see),
  ]
}

const Title = ({ children, n }: { children: string; n: number }) => (
  <>
    {children} <span className="tabular-nums">{number(n)}</span>
  </>
)
const More = ({ n }: { n: number }) => (n > 0 ? <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('syncOverview.n-more', { n: number(n) })}</p> : null)

const onState = (f: () => void) => onServer('state', f)
/** Where the address book is: in this browser, and on every server it is kept the same with. */
function Servers() {
  const state = useSyncExternalStore(onState, serverState)
  const [local, setLocal] = useState<LocalStorage>(), [used, setUsed] = useState<Used>()
  useEffect(() => {
    let on = true
    void localStorageUse().then((x) => on && setLocal(x), () => {})
    void serverStorageUse().then((x) => on && setUsed(x?.used))
    return () => void (on = false)
  }, [])
  if (!state) return null
  return (
    <>
      {state.temporary && <Notice className="mx-3 mb-4">{tr('syncOverview.temporary')}</Notice>}
      <Group title={tr('syncOverview.servers')}>
        <SyncRow picture={<AppWindow className="size-5" />} title={tr('syncOverview.this-browser')} sub={tr('syncOverview.this-browser-about')}>
          {local && <StorageUse parts={local.parts} />}
        </SyncRow>
        {state.peers.map((p) => (
          <SyncRow
            key={p.id}
            picture={p.connected ? <CloudCheck className="size-5" /> : <CloudOff className="size-5" />}
            title={p.name}
            sub={!p.connected ? tr('syncOverview.server-offline') : p.loaded ? tr('syncOverview.server-connected') : tr('syncOverview.server-loading', { part: Math.round(p.part * 100) })}
            fault={p.rejected ? tr('transfer.password') : undefined}
          >
            {used && <UsedBy used={used} />}
          </SyncRow>
        ))}
      </Group>
      <Archives />
    </>
  )
}

/** Everything that is still on its way to the server, one by one, and what is wrong with it. Kept up to date. */
export function SyncDialog({ open, onOpenChange, presence }: { open: boolean; onOpenChange: (open: boolean) => void; presence: PresenceState[] }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('syncOverview.title')}>
      {open && <SyncOverview presence={presence} onClose={() => onOpenChange(false)} />}
    </SheetDialog>
  )
}

function SyncOverview({ presence, onClose }: { presence: PresenceState[]; onClose: () => void }) {
  const { provider, doc, status } = useApp()
  const state = useSyncState(), running = useRunning(), people = onlinePeople(doc, presence)
  useSendingNow()
  const files = transfers(), reading = readingFiles(), { list } = useUnsent(true)
  const sending = new Set(files.map((t) => t.id))
  // the files have their own list
  const changes = (list ?? []).filter((x) => !sending.has(x.id))
  const nothing = list && !files.length && !reading && !changes.length
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X />
          </RoundButton>
        }
        title={state.label}
        subtitle={tr('syncOverview.last-synced', { when: status.lastSyncAt ? fmtTime(status.lastSyncAt) : tr('syncOverview.never') })}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        {state.is === 'offline' && <Notice className="mx-3 mb-4">{tr('syncOverview.offline-about')}</Notice>}
        {files.length + reading > 0 && (
          <Group title={<Title n={files.length + reading}>{tr('syncOverview.files')}</Title>}>
            {files.slice(0, SHOWN).map((t) => (
              <FileRow key={t.id} t={t} />
            ))}
            {reading > 0 && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('syncOverview.n-files-reading', { n: number(reading) })}</p>}
            <More n={files.length - SHOWN} />
          </Group>
        )}
        {changes.length > 0 && (
          <Group title={<Title n={changes.length}>{tr('syncOverview.changes')}</Title>}>
            {changes.slice(0, SHOWN).map((x) => {
              const m = mediaOf(x.id)
              return <SyncRow key={x.id} picture={m ? <MediaCrop m={m} size={40} className="size-full" /> : <RefreshCw className="size-5" />} title={x.title} sub={[x.kind, ...x.what].filter(Boolean).join('\n')} fault={faultOf(x.id)} />
            })}
            <More n={changes.length - SHOWN} />
          </Group>
        )}
        {running.length > 0 && (
          <Group title={tr('syncOverview.running')}>
            {running.map(({ icon: Icon, ...r }) => (
              <SyncRow key={r.title} picture={<Icon className="size-5" />} {...r} />
            ))}
          </Group>
        )}
        {nothing && state.is !== 'offline' && <Empty icon={CloudCheck} title={tr('syncOverview.all-sent')} />}
        <Servers />
        {people.length > 0 && (
          <p className="mx-6 mb-4 flex items-center gap-2 text-xs text-muted-foreground">
            <PresenceDots who={presence} /> {tr('syncOverview.online-now', { people: onlineList(people) })}
          </p>
        )}
      </div>
      <div className="p-3">
        <Button
          size="lg"
          variant="secondary"
          className="h-11 w-full bg-background text-base shadow-xs dark:bg-muted"
          onClick={() => {
            provider.reconnect()
            void retryAll()
          }}
        >
          <RefreshCw /> {nothing ? tr('syncOverview.reconnect') : tr('syncOverview.retry')}
        </Button>
      </div>
    </div>
  )
}
