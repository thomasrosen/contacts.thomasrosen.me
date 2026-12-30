import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus } from '@/components/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { languageOfText } from '@/i18n/detect'
import { baseOf, closest, locale, LOCALES } from '@/i18n/locale'
import { cn } from '@/lib/utils'
import { languageLabel } from '@/model/languages'
import { mainLanguage, setTexts, textsOf } from '@/model/words'
import { inputClass } from './FormRows'
import { LanguagePicker } from './LanguageRow'

/** "DE" of "de-AT" */
const shortCode = (tag: string) => baseOf(tag).toUpperCase()

/** The languages of the app and those in use, then all others by name. */
function LanguageMenu({ tag, tags, title, onPick, className, children }: { tag?: string; tags: string[]; title: string; onPick: (tag: string) => void; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const pick = (t: string) => {
    setOpen(false)
    onPick(t)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className} title={title} aria-label={title}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-0.5 p-1.5">
        {tags.map((t) => (
          <button key={t} type="button" className={cn('flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-muted', t === tag && 'font-medium')} onClick={() => pick(t)}>
            <span className="min-w-0 flex-1 truncate">{languageLabel(t)}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{t}</span>
          </button>
        ))}
        <div className={cn(tags.length > 0 && 'mt-1')}>
          <LanguagePicker tag="" custom="" onPick={(o) => pick(o.tag)} />
        </div>
      </PopoverContent>
    </Popover>
  )
}

type Texts = Record<string, string>
/** What is being changed: the texts it began with, and the language the name is kept in. */
type Draft = { texts: Texts; main: string }
/** The languages of a name that is kept elsewhere than in the words: all its texts, the one that stands for it first, and saving them, which returns that one. */
export type Kept = { texts: Texts; set: (texts: Texts, main: string) => string }

/**
 * A name in one or more languages (words.ts). The field shows the one of the app's language, the small
 * button in it says which language that is and changes it, the others stand below and come up when
 * clicked. When a text looks like another language, a small button offers to change that.
 * `value` is the name that is kept; `onChange` gets it when it changed, with `live` while it is typed.
 */
export function LabelField({ value, onChange, live, required, label, placeholder, autoFocus, note, kept, maxLength, className, inputClassName }: { value: string; onChange: (name: string) => void; live?: boolean; /** can't be emptied */ required?: boolean; label?: string; placeholder?: string; autoFocus?: boolean; /** said below while a name is typed */ note?: (name: string) => string | false; /** a name that is not one of the words of the address book: where its languages are kept instead */ kept?: Kept; maxLength?: number; className?: string; inputClassName?: string }) {
  const { doc } = useApp()
  const stored = kept ? kept.texts : textsOf(doc, value)
  // without a text in the language of the app the field is empty, and the others show what it is called there
  const [lang, setLang] = useState(() => closest(locale, Object.keys(stored)) ?? locale)
  const [draft, setDraft] = useState<Draft | null>(null)
  const { texts, main } = draft ?? { texts: stored, main: kept ? (Object.keys(stored)[0] ?? lang) : value ? mainLanguage(doc, value) : lang }
  const text = texts[lang] ?? ''

  const save = (next: Draft | null) => {
    if (!next) return
    const left = Object.values(next.texts).some((t) => t.trim())
    setDraft(null)
    if (!left && required) return
    const name = kept ? kept.set(left ? next.texts : {}, next.main) : left ? setTexts(doc, next.texts, next.main) : ''
    if (name !== value) onChange(name)
  }
  // closed while still typing (Escape, another tile): what was typed counts
  const last = useRef<() => void>(() => {})
  useEffect(() => {
    last.current = () => save(draft)
  })
  useEffect(() => () => last.current(), [])

  const type = (t: string) => {
    const next = { texts: { ...texts, [lang]: t }, main }
    setDraft(next)
    if (live && next.main === lang) onChange(t)
  }
  /** "en" is meant as the English that is there, or that of the app */
  const same = (tag: string) => (tag.includes('-') ? tag : ([...Object.keys(texts), ...LOCALES].find((l) => baseOf(l) === tag.toLowerCase()) ?? tag))
  /** Another language: its text if there is one, else what is in the field is in that language. */
  const change = (to: string) => {
    if (texts[to] || !text.trim()) {
      save(draft)
      return setLang(to)
    }
    const rest = { ...texts }
    delete rest[lang]
    save({ texts: { ...rest, [to]: text }, main: main === lang ? to : main })
    setLang(to)
  }
  const go = (to: string) => {
    save(draft)
    setLang(to)
  }

  const others = Object.keys(texts).filter((l) => l !== lang && texts[l].trim())
  const seen = text.trim() ? languageOfText(text) : undefined
  // only when it says something: not for a dialect of the same language, nor where that one has a text
  const other = seen && !closest(seen, [lang]) && !closest(seen, others) ? same(seen) : undefined
  const says = draft && main === lang && text.trim() && note?.(text.trim())
  const missing = LOCALES.filter((l) => l !== lang && !others.includes(l))
  const small = 'inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground'
  return (
    <div className={cn('min-w-0 flex-1', className)}>
      <div className="relative">
        <input
          lang={lang}
          className={cn(inputClass, 'pr-14', inputClassName)}
          value={text}
          aria-label={label}
          placeholder={placeholder}
          autoFocus={autoFocus}
          maxLength={maxLength}
          onChange={(e) => type(e.target.value)}
          onBlur={() => save(draft)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <LanguageMenu
          tag={lang}
          tags={[...new Set([...LOCALES, lang, ...others])]}
          title={tr('labelField.language', { language: languageLabel(lang) })}
          onPick={(t) => change(same(t))}
          className="absolute inset-y-0 right-1 my-auto flex h-7 items-center gap-0.5 rounded-md px-1.5 text-2xs font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
        >
          {shortCode(lang)}
          <ChevronDown className="size-3" />
        </LanguageMenu>
      </div>
      {says && <p className="px-2 pt-1 text-xs text-muted-foreground">{says}</p>}
      {(others.length > 0 || text.trim()) && (
        <div className="-mb-1 flex flex-wrap items-center gap-x-0.5 pt-1">
          {other && (
            <button type="button" className={cn(small, 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary')} title={tr('labelField.change-to', { language: languageLabel(other) })} onClick={() => change(other)}>
              {tr('labelField.is-it', { language: languageLabel(baseOf(other)) })}
            </button>
          )}
          {others.map((l) => (
            <button key={l} type="button" lang={l} className={small} title={languageLabel(l)} onClick={() => go(l)}>
              <span className="shrink-0 text-3xs font-medium opacity-70">{shortCode(l)}</span>
              <span className="truncate">{texts[l]}</span>
            </button>
          ))}
          <LanguageMenu tags={missing} title={tr('labelField.language-add')} onPick={(t) => go(same(t))} className={small}>
            <Plus className="size-3" />
          </LanguageMenu>
        </div>
      )}
    </div>
  )
}
