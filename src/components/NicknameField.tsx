import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { X } from '@/components/icons'
import { useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { PERSON_FIELDS } from '@/model/fields'
import { getThing, nickNamed, nicknamesOf, propsOf, sameNick, setProp, type Nick } from '@/model/ops'
import { LabelInput } from './Fields'
import { useReadOnly } from './Grouped'
import { TextSuggest } from './TextSuggest'

/** What is said about somebody, without the nickname that stands in the field below anyway. */
export const subWithout = (sub: string, nick: Nick | undefined) => (nick ? sub.split(' · ').filter((s) => s !== nick.name).join(' · ') : sub)

/**
 * The nickname a person goes by here (on a photo, at an event, in a connection). Empty for almost
 * everybody. Their nicknames are offered; a new one typed here is added to the person.
 */
export function NicknameField({ who, nick, onChange, className }: { who: string; nick: Nick | undefined; onChange: (as: string) => void; className?: string }) {
  const { doc, user } = useApp()
  const read = useReadOnly()
  const [typed, setTyped] = useState<string>()
  // a fresh field each time it is left, or suggestions that only came with the new name would open
  const [times, setTimes] = useState(0)
  const t = getThing(doc, who), all = nicknamesOf(t)
  if (read) return nick ? <span className={cn('block truncate text-xs text-muted-foreground', className)}>{tr('nicknameField.as-name', { name: nick.name })}</span> : null
  const save = (name: string) => {
    setTyped(undefined)
    if (sameNick(name, nick?.name ?? '')) return
    onChange(name.trim() ? nickNamed(doc, user, who, name) : '')
  }
  const own = nick && propsOf(t, 'nickname').find(([id]) => id === nick.id)?.[1]
  return (
    <div
      className={cn('flex min-w-0 items-center gap-1 text-xs text-muted-foreground', className)}
      onKeyDown={(e) => {
        // with a suggestion lit up it takes that one
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.target.getAttribute('aria-activedescendant')) e.target.blur()
      }}
    >
      {nick && <span className="shrink-0">{tr('nicknameField.as')}</span>}
      <TextSuggest
        key={times}
        className="flex-1"
        inputClassName={cn('truncate py-0.5 text-xs', nick && 'font-medium text-foreground')}
        placeholder={tr('nicknameField.under-nickname-ask')}
        title={tr('nicknameField.under-nickname')}
        value={typed ?? nick?.name ?? ''}
        suggestions={all.map((n) => n.name)}
        mark={(name) => wordText(doc, all.find((n) => n.name === name)?.label ?? '') || undefined}
        onChange={setTyped}
        onPick={save}
        onBlur={(name) => {
          save(name)
          setTimes(times + 1)
        }}
      />
      {own && <LabelInput def={PERSON_FIELDS.nickname} value={String(own.get('label') ?? '')} onChange={(label) => setProp(doc, user, t!, nick.id, 'label', label)} className="w-24 shrink-0" inputClassName="py-0.5 text-xs" />}
      {nick && (
        <button type="button" className="-mr-1 flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-muted hover:text-foreground" title={tr('nicknameField.without')} aria-label={tr('nicknameField.without')} onClick={() => onChange('')}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}
