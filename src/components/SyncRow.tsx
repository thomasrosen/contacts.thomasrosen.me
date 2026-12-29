import type { ReactNode } from 'react'
import { Check, TriangleAlert, X } from '@/components/icons'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { RowText } from './ListRow'
import { Badge } from './ui/badge'
import { ProgressBar } from './LoadingScreen'

/** The picture of a line; `on`: connected or not, as a small sign on it. */
export function SyncPicture({ on, children }: { on?: boolean; children: ReactNode }) {
  const Sign = on ? Check : X
  return (
    <span className="relative shrink-0">
      <span className="flex size-10 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">{children}</span>
      {on !== undefined && (
        <span role="img" title={on ? tr('servers.on') : tr('servers.off')} aria-label={on ? tr('servers.on') : tr('servers.off')} className={cn('absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full text-white ring-2 ring-background', on ? 'bg-[#34C759] dark:bg-[#30D158]' : 'bg-red-500')}>
          <Sign className="size-3" bold />
        </span>
      )}
    </span>
  )
}

/** Something on its way to a server, or a server: how far it is, and why it doesn't work. `on`: connected or not, as a small sign on the picture. */
export function SyncRow({ picture, title, sub, id, part, fault, on, action, children }: { picture: ReactNode; title: string; sub?: string; /** of a server */ id?: string; on?: boolean; /** at the end */ action?: ReactNode; /** below that */ children?: ReactNode; /** 0 to 1: with a bar */ part?: number; fault?: string }) {
  return (
    <div className={cn('flex gap-3 px-3 py-2.5', sub || id || children || part !== undefined || fault ? 'items-start' : 'items-center')}>
      <SyncPicture on={on}>{picture}</SyncPicture>
      <RowText title={title} wrap>
        {sub && <span className="block text-xs wrap-anywhere whitespace-pre-line text-muted-foreground tabular-nums">{sub}</span>}
        {id && (
          <Badge variant="secondary" className="mt-1 h-4.5 gap-1.5 px-1.5 font-mono text-2xs font-normal text-muted-foreground" title={tr('servers.id', { id })}>
            <span aria-hidden className="opacity-60">
              ID
            </span>
            {id}
          </Badge>
        )}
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
      {action}
    </div>
  )
}
