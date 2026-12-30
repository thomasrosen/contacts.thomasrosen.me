import { tr } from '@/i18n'
import { X } from '@/components/icons'
import { useEffect, useRef } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { liveFacts } from '@/model/facts'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { FactRow } from './parts'

/** Facts that were tapped in the calendar. */
export function FactSheet({ title, ids, onClose }: { title: string; ids: string[]; onClose: () => void }) {
  const { doc } = useApp()
  useDocVersion(doc)
  const facts = liveFacts(doc).filter((f) => ids.includes(f.id))
  // something in them was opened: it lies under this
  const past = useUi((u) => u.past), first = useRef(past)
  useEffect(() => {
    if (past !== first.current || !facts.length) onClose()
  })
  return (
    <SheetDialog onOpenChange={(open) => !open && onClose()} label={title} className="h-auto sm:max-w-md">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={onClose}>
              <X className="size-5" />
            </RoundButton>
          }
          title={title}
          help="facts"
          subtitle={tr('common.facts')}
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-2 pb-4">
          <Group>
            {facts.map((f) => <FactRow key={f.id} fact={f} />)}
          </Group>
        </div>
      </div>
    </SheetDialog>
  )
}
