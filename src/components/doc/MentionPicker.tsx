import { useMemo } from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useApp } from '@/context'
import { mediaIn } from '@/model/facts'
import { likelyPeople } from '@/model/matters'
import { resolveWho } from '@/model/ops'
import { LinkPicker } from '../facts/LinkPicker'

/** What an ID is in a text: files have none of the prefix facts use. */
export const written = (id: string) => mediaIn(id) || id

/**
 * Choosing whom or what a text mentions: while a name is typed after an @ (`typed`), or for `words`.
 * `ids`: whom they mean so far, `many`: several. `likelyFor`: who is probably meant, `people`: who is named in the text (their
 * dates come first). `onCreate`: somebody or something new was added for it.
 */
export function MentionPicker({ at, typed, words = '', ids = [], many, likelyFor, people, onChange, onRemove, onClose, onCreate }: { at: () => DOMRect; typed?: string; words?: string; ids?: string[]; many?: boolean; likelyFor?: (words: string) => string[]; people?: string[]; onCreate?: (id: string) => void; onChange: (ids: string[], done: boolean) => void; onRemove?: () => void; onClose: () => void }) {
  const { doc, user } = useApp()
  const likely = useMemo(() => likelyPeople(doc, resolveWho(doc, user), 6), [doc, user])
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverContent align="start" side="bottom" sideOffset={6} initialFocus={typed === undefined} finalFocus={false} className="w-72 gap-0 p-0" anchor={{ getBoundingClientRect: at }}>
        <LinkPicker words={words} typed={typed} ids={ids} many={many} people={people} likely={() => (likelyFor ? likelyFor(words) : words ? [] : likely)} linked={!!onRemove} onChange={onChange} onCreate={onCreate} onRemove={() => onRemove?.()} />
      </PopoverContent>
    </Popover>
  )
}
