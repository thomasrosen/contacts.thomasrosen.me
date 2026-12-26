import { tr } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { DEFAULT_LANG } from '@/model/profileTemplate'
import { languageLabel } from '@/model/languages'
import { profileOf, serviceForUrl, templateHasLang } from '@/model/ops'
import { WrapInput } from './WrapInput'

/**
 * Value of an online profile. Shown: the name in bold with its link below; tapping the name edits
 * what is stored, a username or a link. A pasted link of another known service switches to it.
 */
export function ProfileValue({
  label,
  value,
  lang,
  autoFocus,
  onValue,
  onLabel,
  onLang,
}: {
  label: string
  value: string
  lang: string
  autoFocus?: boolean
  onValue: (v: string) => void
  onLabel: (v: string) => void
  onLang: (v: string) => void
}) {
  const { doc } = useApp()
  const [editing, setEditing] = useState(!!autoFocus)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const profile = profileOf(doc, label, value, lang)
  const askLang = !profile.isUrl && templateHasLang(doc, label)

  // opened by a tap on the name: straight into the field, cursor at the end
  const byTap = useRef(false)
  useEffect(() => {
    if (!editing || !byTap.current) return
    byTap.current = false
    input.current?.focus()
    input.current?.setSelectionRange(value.length, value.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  if (value.trim() && !editing)
    return (
      <div className="min-w-0 py-1">
        <button
          type="button"
          className="block w-full cursor-text text-left text-sm [overflow-wrap:anywhere]"
          title={tr('common.edit')}
          onClick={() => {
            byTap.current = true
            setEditing(true)
          }}
        >
          <span className={profile.user ? 'font-semibold' : undefined}>{profile.user ?? value}</span>
          {profile.user && profile.lang && <span className="ml-1.5 text-xs text-muted-foreground">{languageLabel(profile.lang)}</span>}
        </button>
        {profile.url && (
          <a href={profile.url} target="_blank" rel="noreferrer" className="block text-xs text-muted-foreground [overflow-wrap:anywhere] hover:text-foreground hover:underline">
            {profile.user ? profile.url : tr('common.open')}
          </a>
        )}
      </div>
    )

  return (
    <div
      ref={box}
      onFocus={() => setEditing(true)}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget)) setEditing(false)
      }}
    >
      <WrapInput
        inputRef={input}
        value={value}
        autoFocus={autoFocus}
        placeholder={tr('common.username-or-link')}
        aria-label={tr('profileValue.named-username-or-link', { x: label || tr('profileValue.profile') })}
        onValue={(v) => {
          onValue(v)
          const other = serviceForUrl(doc, label, v)
          if (other) onLabel(other)
        }}
      />
      {askLang && value.trim() && (
        <label className="flex items-center gap-2 pb-1 text-xs text-muted-foreground">
          {tr('common.language')}
          <input
            className="w-14 rounded-md bg-muted px-1.5 py-0.5 font-mono text-foreground outline-none placeholder:text-muted-foreground/60"
            value={lang}
            placeholder={DEFAULT_LANG}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => onLang(e.target.value.toLowerCase().replace(/[^a-z-]/g, ''))}
          />
          {languageLabel(lang || DEFAULT_LANG)}
        </label>
      )}
    </div>
  )
}
