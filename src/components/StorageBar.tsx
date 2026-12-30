import { tr } from '@/i18n'
import { fmtBytes } from '@/lib/bytes'
import { cn } from '@/lib/utils'
import type { LocalPart } from '@/model/storage'
import type { Used } from '@/server/homes'

/*
 * What takes how much space, as one bar in colours, like the storage in the iPhone's settings: in the
 * statistics (StorageCards.tsx) and under each server (SyncOverview.tsx).
 */

export type StoragePart = LocalPart | Exclude<keyof Used, 'free' | 'most'>
/** always these colours, however much each takes */
export const PARTS: Record<StoragePart, { label: string; hint?: string; color: string }> = {
  contacts: { label: tr('common.contacts'), hint: tr('storage.contacts-hint'), color: 'bg-[#ff3b30] dark:bg-[#ff453a]' },
  photos: { label: tr('storage.photos'), hint: tr('storage.photos-hint'), color: 'bg-[#ffb800] dark:bg-[#ffc21a]' },
  photoData: { label: tr('storage.photo-data'), hint: tr('storage.photo-data-hint'), color: 'bg-[#ff8a00] dark:bg-[#ff9f0a]' },
  search: { label: tr('storage.search'), hint: tr('storage.search-hint'), color: 'bg-[#30b0c7] dark:bg-[#40c8e0]' },
  faces: { label: tr('storage.faces'), hint: tr('storage.faces-hint'), color: 'bg-[#ff2d55] dark:bg-[#ff6482]' },
  map: { label: tr('common.map'), hint: tr('storage.map-hint'), color: 'bg-[#34c759] dark:bg-[#30d158]' },
  facts: { label: tr('storage.model-facts'), hint: tr('storage.model-facts-hint'), color: 'bg-[#af52de] dark:bg-[#bf5af2]' },
  similar: { label: tr('storage.model-similar'), hint: tr('storage.model-similar-hint'), color: 'bg-[#5856d6] dark:bg-[#7d7aff]' },
  app: { label: tr('storage.app'), hint: tr('storage.app-hint'), color: 'bg-[#8e8e93] dark:bg-[#98989d]' },
  browser: { label: tr('storage.browser'), hint: tr('storage.browser-hint'), color: 'bg-[#c7c7cc] dark:bg-[#545458]' },
  originals: { label: tr('servers.originals'), color: 'bg-[#ffb800] dark:bg-[#ffc21a]' },
  previews: { label: tr('storage.previews'), color: 'bg-[#34c759] dark:bg-[#30d158]' },
  data: { label: tr('storage.data'), color: 'bg-[#ff8a00] dark:bg-[#ff9f0a]' },
  backups: { label: tr('common.backups'), color: 'bg-[#8e8e93] dark:bg-[#98989d]' },
}

export type Segment = { key: string; color: string; share: number }
export const StorageBar = ({ segments, className }: { segments: Segment[]; className?: string }) => (
  <span className={cn('flex h-4 gap-px overflow-hidden rounded-[5px] bg-foreground/[0.07]', className)} aria-hidden>
    {segments.map((s) => (
      // something is always visible as soon as there is anything
      <span key={s.key} className={cn('h-full transition-[width] duration-700 ease-out', s.color)} style={{ width: `${Math.min(1, s.share) * 100}%`, minWidth: s.share > 0 ? 3 : 0 }} />
    ))}
  </span>
)

/** The parts of one server in a small space: the bar, and below it what each colour is. */
export function StorageUse({ parts, free, brief }: { parts: Partial<Record<StoragePart, number>>; /** still free on its disk */ free?: number; /** without what each colour is */ brief?: boolean }) {
  const all = (Object.entries(parts) as [StoragePart, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]), total = all.reduce((n, [, bytes]) => n + bytes, 0)
  // with what is still free the bar is as long as everything it may take
  const most = total + (free ?? 0)
  if (!most) return null
  return (
    <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
      {[free === undefined ? tr('storage.total', { size: fmtBytes(total) }) : tr('storage.total-of', { size: fmtBytes(total), of: fmtBytes(most) }), free !== undefined && tr('archive.free', { size: fmtBytes(free) })].filter(Boolean).join(' · ')}
      <StorageBar className="mt-1.5 h-2.5" segments={all.map(([key, bytes]) => ({ key, color: PARTS[key].color, share: bytes / most }))} />
      {free === 0 && <span className="mt-1.5 block text-amber-700 dark:text-amber-400">{tr('storage.no-room')}</span>}
      {!brief && (
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {all.map(([key, bytes]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className={cn('size-2 shrink-0 rounded-full', PARTS[key].color)} />
              {PARTS[key].label} {fmtBytes(bytes)}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
