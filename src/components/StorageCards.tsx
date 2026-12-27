import { locale, tr } from '@/i18n'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { useApp } from '@/context'
import { fmtBytes } from '@/lib/bytes'
import { cn } from '@/lib/utils'
import { cacheSizes, emptyCache, limitPictures, type CachePart } from '@/model/cache'
import { limit, LIMITS } from '@/model/mediaKeep'
import { localStorageUse, serverStorageUse, type LocalPart, type LocalStorage } from '@/model/storage'
import type { StorageInfo } from '@/model/sync'

/*
 * Top of the statistics: how much of the database and of the cloud storage is used, and what
 * takes the space on this device. One bar each, like the storage in the iPhone's settings.
 */

/** always this order and these colours, however much each takes */
const PARTS: Record<LocalPart, { label: string; color: string }> = {
  contacts: { label: tr('common.contacts'), color: 'bg-[#ff3b30] dark:bg-[#ff453a]' },
  photos: { label: tr('storage.photos'), color: 'bg-[#ffb800] dark:bg-[#ffc21a]' },
  map: { label: tr('common.map'), color: 'bg-[#34c759] dark:bg-[#30d158]' },
  facts: { label: tr('storage.model-facts'), color: 'bg-[#af52de] dark:bg-[#bf5af2]' },
  similar: { label: tr('storage.model-similar'), color: 'bg-[#5856d6] dark:bg-[#7d7aff]' },
  app: { label: tr('storage.app'), color: 'bg-[#8e8e93] dark:bg-[#98989d]' },
  other: { label: tr('storage.other'), color: 'bg-[#c7c7cc] dark:bg-[#545458]' },
}
/** only named when there is something */
const OPTIONAL: LocalPart[] = ['facts', 'similar', 'other']
const BAR = 'flex h-4 gap-px overflow-hidden rounded-[5px] bg-foreground/[0.07]'

type Segment = { key: string; color: string; share: number }

function StorageCard({ title, used, of, segments, children, className }: { title: string; used?: string; of?: string; segments: Segment[]; children?: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-2xl bg-card px-4 py-3.5 text-card-foreground ring-1 ring-foreground/[0.07] sm:px-5 sm:py-4', className)}>
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="truncate text-base font-semibold tracking-tight">{title}</h2>
        <span className="shrink-0 text-sm tabular-nums">
          {used ?? '–'}
          {used && of && <span className="text-muted-foreground"> {tr('storage.of', { of })}</span>}
        </span>
      </header>
      <div className={BAR} aria-hidden>
        {segments.map((s) => (
          // something is always visible as soon as there is anything
          <div key={s.key} className={cn('h-full shrink-0 transition-[width] duration-700 ease-out', s.color)} style={{ width: s.share > 0 ? `max(3px, ${Math.min(1, s.share) * 100}%)` : 0 }} />
        ))}
      </div>
      <div className="mt-2.5 text-xs text-muted-foreground tabular-nums">{children}</div>
    </section>
  )
}

const limitText = (bytes: number) => (bytes === Infinity ? tr('storage.limit-none') : fmtBytes(bytes))

/** How much pictures may take here, and removing what comes back by itself. */
function Room({ onChange }: { onChange: () => void }) {
  const [most, setMost] = useState(limit)
  const [open, setOpen] = useState(false)
  return (
    <div className="-mx-3 mt-3 border-t pt-1 text-foreground">
      <ChoiceRow
        label={tr('storage.limit')}
        value={String(most)}
        options={LIMITS.map((l) => ({ value: String(l), label: limitText(l) }))}
        onChange={(v) => {
          setMost(Number(v))
          void limitPictures(Number(v)).then(onChange)
        }}
      />
      <p className="px-3 pb-3 text-xs text-muted-foreground">{tr('storage.limit-hint')}</p>
      <Button variant="secondary" className="mx-3 h-10 w-[calc(100%-1.5rem)] rounded-full" onClick={() => setOpen(true)}>
        {tr('storage.empty')}
      </Button>
      <EmptyCacheDialog open={open} onOpenChange={setOpen} onDone={onChange} />
    </div>
  )
}

const CACHE_PARTS: CachePart[] = ['photos', 'map', 'facts', 'similar']
/** Chooses what is removed from this device; all of it is loaded again when it is needed. */
function EmptyCacheDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [sizes, setSizes] = useState<Record<CachePart, number> | null>(null)
  const [kept, setKept] = useState<CachePart[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    let on = true
    setSizes(null)
    setKept([])
    void cacheSizes().then((s) => on && setSizes(s))
    return () => {
      on = false
    }
  }, [open])
  const chosen = CACHE_PARTS.filter((p) => sizes?.[p] && !kept.includes(p))
  const empty = async () => {
    setBusy(true)
    await emptyCache(chosen).catch((err) => console.error('empty cache', err))
    setBusy(false)
    onOpenChange(false)
    onDone()
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogTitle>{tr('storage.empty')}</DialogTitle>
        <DialogDescription>{tr('storage.empty-about')}</DialogDescription>
        <div className="divide-y rounded-2xl bg-muted/50">
          {CACHE_PARTS.map((p) => (
            <SwitchRow
              key={p}
              label={PARTS[p].label}
              extra={<span className="text-muted-foreground tabular-nums">{sizes ? fmtBytes(sizes[p]) : '–'}</span>}
              disabled={!sizes?.[p] || busy}
              checked={chosen.includes(p)}
              onChange={(on) => setKept((k) => (on ? k.filter((x) => x !== p) : [...k, p]))}
            />
          ))}
        </div>
        <Button variant="destructive" className="h-11 rounded-full" disabled={!chosen.length || busy} onClick={() => void empty()}>
          {chosen.length ? tr('storage.empty-do', { bytes: fmtBytes(chosen.reduce((n, p) => n + sizes![p], 0)) }) : tr('storage.empty')}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString(locale)} ${n === 1 ? one : many}`

export function Storage() {
  const { doc, accessKey } = useApp()
  const [server, setServer] = useState<StorageInfo | null>(null)
  const [local, setLocal] = useState<LocalStorage | null>(null)
  useEffect(() => {
    let on = true
    void serverStorageUse(accessKey).then((x) => on && setServer(x))
    void localStorageUse(doc).then((x) => on && setLocal(x))
    return () => {
      on = false
    }
  }, [doc, accessKey])
  const measure = useCallback(() => void localStorageUse(doc).then(setLocal), [doc])

  const media = server?.media
  const localBytes = (key: LocalPart) => local?.parts.find((p) => p.key === key)?.bytes ?? 0
  const other = media ? media.n - media.pictures : 0
  return (
    <div className="mb-3 grid gap-3 sm:mb-4 sm:gap-4 @2xl:grid-cols-2 @[70rem]:grid-cols-[1fr_1.4fr]">
      <StorageCard
        title={tr('storage.database')}
        used={server ? fmtBytes(server.databaseBytes) : undefined}
        of={server ? fmtBytes(server.limitBytes) : undefined}
        segments={[{ key: 'db', color: 'bg-blue-500 dark:bg-blue-400', share: server ? server.databaseBytes / server.limitBytes : 0 }]}
      >
        {server ? count(server.backups.n, tr('storage.backup'), tr('storage.backups')) : ' '}
      </StorageCard>
      <StorageCard
        title={tr('storage.photos-cloud')}
        used={media ? fmtBytes(media.bytes) : undefined}
        of={media ? fmtBytes(media.limitBytes) : undefined}
        segments={[{ key: 'media', color: PARTS.photos.color, share: media ? media.bytes / media.limitBytes : 0 }]}
      >
        {media ? [count(media.pictures, tr('storage.photo'), tr('storage.photos')), other > 0 && count(other, tr('storage.file'), tr('storage.files'))].filter(Boolean).join(' · ') : ' '}
      </StorageCard>
      <StorageCard
        className="@2xl:col-span-2 @[70rem]:col-span-1 @[70rem]:col-start-2 @[70rem]:row-span-2 @[70rem]:row-start-1"
        title={tr('storage.this-device')}
        used={local ? fmtBytes(local.total) : undefined}
        segments={(local?.parts ?? []).map((p) => ({ key: p.key, color: PARTS[p.key].color, share: p.bytes / Math.max(1, local!.total) }))}
      >
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {(Object.keys(PARTS) as LocalPart[]).filter((key) => !OPTIONAL.includes(key) || localBytes(key) > 0).map((key) => (
            <li key={key} className="flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', PARTS[key].color)} />
              {PARTS[key].label}
              <span className="text-foreground">{local ? fmtBytes(localBytes(key)) : '–'}</span>
            </li>
          ))}
        </ul>
        {localBytes('other') > 0 && <p className="mt-2">{tr('storage.other-about')}</p>}
        <Room onChange={measure} />
      </StorageCard>
    </div>
  )
}
