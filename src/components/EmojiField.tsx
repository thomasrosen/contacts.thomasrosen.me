import { tr } from '@/i18n'
import { useRef } from 'react'

/** What a person sees as one character: an emoji is often several of them in a row. */
const characters = (text: string) => [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(text)].map((s) => s.segment).filter((s) => s.trim())

/**
 * A small text field for one emoji (any other single character works as well). What is typed takes
 * the place of what was there. No web page can ask for the emoji keyboard, so the normal one opens.
 */
export function EmojiField({ value, onChange, label = tr('emojiField.emoji') }: { value: string; onChange: (emoji: string) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <input
      ref={ref}
      className="size-9 shrink-0 rounded-lg bg-muted text-center text-xl leading-none caret-transparent outline-none placeholder:opacity-30 placeholder:grayscale focus:ring-2 focus:ring-ring/40"
      value={value}
      placeholder="🙂"
      aria-label={label}
      title={label}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const typed = e.target.value
        // the new one may stand before or after the old one
        const rest = value && typed !== value && typed.includes(value) ? typed.replace(value, '') : typed
        const next = characters(rest).at(-1) ?? (typed.trim() ? value : '')
        if (next !== value) onChange(next)
        requestAnimationFrame(() => ref.current === document.activeElement && ref.current?.select())
      }}
    />
  )
}
