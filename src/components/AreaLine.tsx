import { Eye, Pencil, Shield } from '@/components/icons'
import { useApp } from '@/context'
import { tr, type Key } from '@/i18n'
import { areaName } from '@/model/areaNames'
import type { AreaInfo } from '@/model/areas/list'
import type { Right } from '@/model/areas/scope'
import { cn } from '@/lib/utils'
import { AreaSign } from './AreaSign'

const ICON = { read: Eye, write: Pencil, moderate: Shield } satisfies Record<Right, unknown>
const NAME: Record<Right, Key> = { moderate: 'areas.role-moderate', write: 'areas.role-write', read: 'areas.role-read' }

/** The sign of what somebody may do in an area: read, edit or moderate. The same three as where roles are given (Areas.tsx). */
export function RightIcon({ right, className }: { right: Right; className?: string }) {
  const Icon = ICON[right]
  return (
    <span role="img" aria-label={tr(NAME[right])} title={tr(NAME[right])} className={cn('inline-flex shrink-0 text-muted-foreground [&_svg]:size-4', className)}>
      <Icon />
    </span>
  )
}

/** What stands below an area that is listed although it can not be chosen: whoever looks only reads there. */
export const readNote = (a: Pick<AreaInfo, 'right'>) => (a.right === 'read' ? tr('areas.only-read') : undefined)

/**
 * One area in a list to choose from, for any row: its sign, its name, and at the end what whoever looks may do
 * there. `note`: a small line below the name, where it can not be chosen (`readNote`).
 */
export function AreaLine({ area, note }: { area: AreaInfo; note?: string }) {
  const { doc, user } = useApp()
  return (
    <>
      <AreaSign colors={[area.color]} size="md" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{areaName(doc, area, user)}</span>
        {note && <span className="truncate text-xs text-muted-foreground">{note}</span>}
      </span>
      {area.right && <RightIcon right={area.right} />}
    </>
  )
}
