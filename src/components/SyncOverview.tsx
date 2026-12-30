import { number, tr } from '@/i18n'
import { useSyncExternalStore } from 'react'
import { CloudCheck, Download, FileText, HardDrive, RefreshCw, ScanFace, ScanSearch, TriangleAlert, X, type IconType } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { textOfLine } from '@/archive/lines'
import { onServer, serverState } from '@/browser/page'
import { useApp } from '@/context'
import type { Line } from '@/desktop/bridge'
import { fmtBytes } from '@/lib/bytes'
import { updateProgress, useAppUpdate } from '@/model/appUpdate'
import { useDesktop } from '@/model/desktop'
import { useSignedOut } from '@/model/signedOut'
import { useFaceScan } from '@/model/faceScan'
import { hasPicture } from '@/model/media'
import { mediaOf, readingFiles, transfers, type Transfer } from '@/model/mediaStore'
import { faultOf, retryAll, useSendingNow } from '@/model/sending'
import { DocIcon } from './doc/DocThumb'
import { Empty } from './Empty'
import { fmtTime } from './Fields'
import { Group } from './Grouped'
import { Notice } from './Notice'
import { MediaCrop } from './photo/MediaView'
import { misfit, useMissing } from './ServerList'
import { openServers } from './ServerSettings'
import { useSyncState } from './Settings'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { SyncRow } from './SyncRow'
import { useUnsent } from './Unsent'

/** so many stand in a list; its title counts all */
const SHOWN = 100

const percent = (part: number) => `${Math.round(part * 100)} %`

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

/** What of its status is about things on their way; the rest is about how it is set up. */
const MOVING = new Set<Line['key']>(['archive.cloud-loading', 'archive.n-reading', 'archive.n-left', 'archive.n-missing', 'archive.n-previews', 'archive.n-waiting', 'archive.n-lost', 'archive.n-faults', 'archive.no-room', 'archive.disk-full'])
/** What the server on this computer still has to do, and whether everything is there. */
function useComputer() {
  const state = useDesktop(), r = state?.settings.server ? state.report : undefined
  const left = r?.lines.filter((l) => MOVING.has(l.key)) ?? []
  const whole = r?.lines.find((l) => l.key === 'archive.n-files-all')
  return { name: r?.name || tr('desktop.this-computer'), left, whole: whole && textOfLine(whole) }
}

const onState = (f: () => void) => onServer('state', f)

const Title = ({ children, n }: { children: string; n: number }) => (
  <>
    {children} <span className="tabular-nums">{number(n)}</span>
  </>
)
const More = ({ n }: { n: number }) => (n > 0 ? <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('syncOverview.n-more', { n: number(n) })}</p> : null)

/** Everything that is still on its way to the server, one by one, and what is wrong with it. Kept up to date. */
export function SyncDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('syncOverview.title')} foot>
      {open && <SyncOverview onClose={() => onOpenChange(false)} />}
    </SheetDialog>
  )
}

function SyncOverview({ onClose }: { onClose: () => void }) {
  const { provider, status } = useApp()
  const state = useSyncState(), running = useRunning(), computer = useComputer(), missing = useMissing()
  const server = useSyncExternalStore(onState, serverState), wrong = server?.peers.map((p) => misfit(p.version) ?? (p.rejected ? tr('transfer.password') : undefined)).find(Boolean)
  const [out] = useSignedOut(), trouble = wrong ?? (out && tr('servers.signed-out', { name: out.name }))
  useSendingNow()
  const files = transfers(), reading = readingFiles(), { list } = useUnsent(true)
  const sending = new Set(files.map((t) => t.id))
  // the files have their own list
  const changes = (list ?? []).filter((x) => !sending.has(x.id))
  // the server on this computer says it itself, more exactly
  const archive = computer.left
  const nothing = list && !files.length && !reading && !changes.length, elsewhere = !computer.left.some((l) => l.key === 'archive.n-missing' || l.key === 'archive.n-left') && missing
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SheetHeader
        left={
          <RoundButton title={tr('common.close')} onClick={onClose}>
            <X />
          </RoundButton>
        }
        title={state.label}
        help="servers"
        subtitle={tr('syncOverview.last-synced', { when: status.lastSyncAt ? fmtTime(status.lastSyncAt) : tr('syncOverview.never') })}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
        {server?.temporary && <Notice className="mx-3 mb-4">{tr('syncOverview.temporary')}</Notice>}
        {trouble && (
          <Group>
            <div className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <TriangleAlert className="size-5 shrink-0 text-amber-600" />
              <span className="min-w-0 flex-1">{trouble}</span>
              <Button
                size="sm"
                onClick={() => {
                  onClose()
                  openServers(wrong ? undefined : out?.url)
                }}
              >
                {tr(wrong ? 'servers.window' : 'syncOverview.reconnect')}
              </Button>
            </div>
          </Group>
        )}
        {state.is === 'offline' && !trouble && <Notice className="mx-3 mb-4">{tr('syncOverview.offline-about')}</Notice>}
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
        {(archive.length > 0 || elsewhere) && (
          <Group title={archive.length ? computer.name : tr('servers.originals')}>
            {archive.map((l) => (
              <SyncRow key={l.key} picture={<HardDrive className="size-5" />} title={textOfLine(l)} part={l.part} />
            ))}
            {elsewhere && <SyncRow picture={<HardDrive className="size-5" />} title={elsewhere} />}
          </Group>
        )}
        {nothing && state.is !== 'offline' && !trouble && !archive.length && !elsewhere && <Empty icon={CloudCheck} title={tr('syncOverview.all-sent')} text={computer.whole} />}
      </div>
      <div className="p-3">
        <Button
          size="lg"
          variant="secondary"
          className="h-11 w-full bg-background text-base shadow-xs"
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
