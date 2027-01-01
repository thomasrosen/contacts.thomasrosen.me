import { useState } from 'react'
import { cn } from '@/lib/utils'
import { touch } from './facts/marks'
import { fieldBox } from './Grouped'

/** One part of the date: a small field for digits only. Commits what it can understand; empty = left out. */
export function DatePart({
  value,
  digits,
  parse,
  onChange,
  placeholder,
  title,
  caption,
  className,
  attention,
  onTap,
}: {
  value?: number
  /** at most this many digits; a stored value is shown padded with zeros to it ("04") */
  digits: number
  /** typed digits → the part (undefined = empty), or null while it can't be understood (yet) */
  parse: (text: string) => number | undefined | null
  onChange: (v: number | undefined) => void
  placeholder: string
  title: string
  /** tiny text on the top edge of the field (the day of the week, the month's name) */
  caption?: string
  className?: string
  /** this part is still needed (e.g. the month for a typed day) */
  attention?: boolean
  /** a tap does this; a finger does not begin to type then, so that no keyboard covers what opens */
  onTap?: () => void
}) {
  // what is typed stays as it is until it leaves the field; the stored part is shown otherwise
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (value !== undefined ? String(value).padStart(digits, '0') : '')
  return (
    <span className="relative shrink-0">
      {caption && (
        <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 text-3xs leading-none text-muted-foreground">{caption}</span>
      )}
      <input
        className={cn(
          fieldBox,
          'h-8 min-w-0 px-1 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-ring/40',
          attention && 'ring-2 ring-amber-500/50',
          className,
        )}
        inputMode="numeric"
        maxLength={digits}
        placeholder={placeholder}
        title={title}
        value={text}
        onMouseDown={(e) => onTap && touch() && e.preventDefault()}
        onClick={onTap}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '').slice(0, digits)
          setDraft(v)
          const n = parse(v)
          if (n !== null && n !== value) onChange(n)
        }}
        onBlur={() => setDraft(null)}
      />
    </span>
  )
}

// eslint-disable-next-line react/only-export-components
export const parseDay = (t: string) => {
  if (!t) return undefined
  const n = parseInt(t, 10)
  return n >= 1 && n <= 31 ? n : null
}
// eslint-disable-next-line react/only-export-components
export const parseMonth = (t: string) => {
  if (!t) return undefined
  const n = parseInt(t, 10)
  return n >= 1 && n <= 12 ? n : null
}
// eslint-disable-next-line react/only-export-components
export const parseYear = (t: string) => (!t ? undefined : t.length === 4 ? Number(t) : null)
