import { useMemo } from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { mediaIn } from '@/model/facts'
import { liveThings } from '@/model/ops'
import { KIND } from '@/model/schema'
import { relevance } from '@/model/usage'
import { LinkPicker } from '../facts/LinkPicker'

/** What an ID is in a text: files have none of the prefix facts use. */
export const written = (id: string) => mediaIn(id) || id

/**
 * Choosing whom or what a text mentions: while a name is typed after an @ (`typed`), or for `words`.
 * `ids`: whom they mean so far.
 */
export function MentionPicker({ at, typed, words = '', ids = [], onChange, onRemove, onClose }: { at: () => DOMRect; typed?: string; words?: string; ids?: string[]; onChange: (ids: string[], done: boolean) => void; onRemove?: () => void; onClose: () => void }) {
  const { doc, user } = useApp()
  const likely = useMemo(() => liveThings(doc, KIND.person).map(([id]) => ({ id, n: id === user ? 0 : relevance(doc, id, user) })).sort((a, b) => b.n - a.n).slice(0, 6).map((x) => x.id), [doc, user])
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverContent align="start" side="bottom" sideOffset={6} initialFocus={typed === undefined} finalFocus={false} className="w-72 gap-0 p-0" anchor={{ getBoundingClientRect: at }}>
        <LinkPicker words={words} typed={typed} ids={ids} likely={() => (words ? [] : likely)} linked={!!onRemove} onChange={onChange} onRemove={() => onRemove?.()} />
      </PopoverContent>
    </Popover>
  )
}
