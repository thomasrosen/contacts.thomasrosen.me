import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/** Offered to tap on; any other one can be typed or pasted. */
const GROUPS: [string, string][] = [
  ['Essen und Trinken', '🍰 ☕️ 🍕 🍽️ 🍔 🍜 🍣 🌮 🥐 🍦 🍩 🍹 🍺 🍷 🥗 🍎'],
  ['Ausgehen und Kultur', '🪩 🎶 🎤 ✨ 🎭 🍿 🖼️ 🏛️ 🎡 🎪 🎮 🎳 🏳️‍🌈 🎉 🗽 📸'],
  ['Draußen und Sport', '🌳 🌲 🏔️ 🏖️ 🏊 ⛺️ 🌻 🦆 🏆 ⚽️ 🧗 🛹 🚲 🏋️ 🧘 🛝'],
  ['Alltag', '🛍️ 🛒 👗 💇 📚 🏫 🎓 ⛑️ 🩺 🦷 💊 🐶 🏦 📮 🔧 🧺'],
  ['Unterwegs und Zuhause', '🏠 🏡 🏨 🛏️ 🚂 🚉 🚌 ✈️ ⛴️ ⛽️ 🅿️ 💼 🏢 ⛪️ 🕌 🕍'],
  ['Zeichen', '⭐️ ❤️ 🔥 👍 👣 👶 🌱 📍 🚩 ⛔️ ⚠️ 🔒 💡 🎁 🧭 🗣️'],
]

/** The last emoji in a text (one symbol may be several characters long), '' without one. */
function lastEmoji(text: string) {
  const parts = [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(text)].map((s) => s.segment)
  return parts.findLast((s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)) ?? ''
}

/** A round button with the emoji; tapping it offers some and a field for any other. */
export function EmojiField({ value, onChange, label = 'Emoji' }: { value: string; onChange: (emoji: string) => void; label?: string }) {
  const [open, setOpen] = useState(false)
  const pick = (e: string) => {
    onChange(e)
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-xl leading-none outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/40', !value && 'text-muted-foreground/40 grayscale')} title={`${label} ändern`} aria-label={value ? `${label}: ${value}, ändern` : `${label} wählen`}>
        {value || '🙂'}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-1.5rem)]">
        <div className="flex gap-2">
          <Input
            value=""
            placeholder="Anderes Emoji eintippen"
            aria-label="Anderes Emoji eintippen"
            className="h-9"
            onChange={(e) => {
              const emoji = lastEmoji(e.target.value)
              if (emoji) pick(emoji)
            }}
          />
          {value && (
            <button className="shrink-0 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted" onClick={() => pick('')}>
              Ohne
            </button>
          )}
        </div>
        <div className="max-h-72 overflow-y-auto">
          {GROUPS.map(([title, emojis]) => (
            <div key={title} className="mb-2 last:mb-0">
              <p className="mb-0.5 px-1 text-xs text-muted-foreground">{title}</p>
              <div className="grid grid-cols-8">
                {emojis.split(' ').map((e) => (
                  <button key={e} className={cn('flex aspect-square items-center justify-center rounded-lg text-xl leading-none hover:bg-muted', e === value && 'bg-muted ring-1 ring-ring/40')} onClick={() => pick(e)}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
