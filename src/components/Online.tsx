import { useEffect, useMemo, useState } from 'react'
import { Users, X } from '@/components/icons'
import { MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { onlinePeople, usePresence } from '@/hooks/useY'
import { number, tr } from '@/i18n'
import type { LastSeen } from '@/model/account'
import { askMain } from '@/model/door'
import { displayName, getThing, resolveWho } from '@/model/ops'
import { fmtTime } from './Fields'
import { Group } from './Grouped'
import { ThingIcon } from './photo/things'
import { useSyncStatus } from './Settings'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { SyncRow } from './SyncRow'

/* Who has the app open right now, and when the others had it last (the server's side: src/server/sessions.ts). */

/** IDs of everybody who has the app open, oneself included. */
function useOnline(): Set<string> {
  const { doc, user, provider } = useApp(), states = usePresence(provider), { online } = useSyncStatus()
  return useMemo(() => new Set([...(online ? [resolveWho(doc, user)] : []), ...onlinePeople(doc, states.map(([, s]) => s)).map((p) => p.id)]), [doc, user, states, online])
}

export function OnlineItem({ onClick }: { onClick: () => void }) {
  const n = useOnline().size
  return (
    <MenuItem onClick={onClick}>
      <Users /> {tr('online.title')}
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{number(n)}</span>
    </MenuItem>
  )
}

export function OnlineDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('online.title')}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={() => onOpenChange(false)}>
              <X />
            </RoundButton>
          }
          title={tr('online.title')}
        />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
          <OnlineList />
        </div>
      </div>
    </SheetDialog>
  )
}

/** Those who are here first, then by when they were last. */
export function OnlineList() {
  const { doc } = useApp(), online = useOnline(), [seen, setSeen] = useState<LastSeen[]>([])
  // asked again whenever somebody comes or goes
  const who = [...online].sort().join()
  useEffect(() => {
    let on = true
    void askMain('/api/online')
      .then(async (res) => (res.ok ? ((await res.json()) as LastSeen[]) : undefined))
      .catch(() => undefined)
      .then((list) => on && list && setSeen(list))
    return () => void (on = false)
  }, [who])
  const last = new Map(seen.map((s) => [resolveWho(doc, s.person), s.at]))
  const people = [...new Set([...online, ...last.keys()])].sort((a, b) => Number(online.has(b)) - Number(online.has(a)) || (last.get(b) ?? 0) - (last.get(a) ?? 0))
  return (
    <Group>
      {people.map((id) => {
        const t = getThing(doc, id), at = last.get(id)
        return <SyncRow key={id} picture={<ThingIcon id={id} size={40} />} title={t ? displayName(t) : tr('common.unknown')} on={online.has(id) || undefined} sub={online.has(id) ? tr('online.now') : at ? tr('online.last', { when: fmtTime(at) }) : tr('online.never')} />
      })}
    </Group>
  )
}
