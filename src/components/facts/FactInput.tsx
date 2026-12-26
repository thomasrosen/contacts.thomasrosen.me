import { tr } from '@/i18n'
import { ArrowUp } from '@/components/icons'
import { useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { knownNames } from '@/model/factNames'
import { displayName, getThing } from '@/model/ops'
import { linkWords, newDraft, type Draft } from '@/model/facts'
import { fold } from '@/model/text'
import { appleGreen } from '../Grouped'
import { nameOf, touch } from './marks'
import { MentionIcon } from './parts'

type Picked = { words: string; id: string }

/** A field of its own for a fact, with a list of names after an @. Enter sends it, Shift + Enter makes a new line; with a finger only the button sends. */
export function FactInput({ placeholder, onSubmit }: { placeholder: string; onSubmit: (draft: Draft) => void }) {
  const { doc } = useApp()
  const [text, setText] = useState('')
  const [at, setAt] = useState<{ from: number; query: string } | null>(null)
  const [active, setActive] = useState(0)
  const [picked, setPicked] = useState<Picked[]>([])
  const ref = useRef<HTMLTextAreaElement>(null)

  const hits: Picked[] = []
  if (at) {
    const q = fold(at.query)
    // the shortest names first: "Anna" before "Annas Bäckerei"
    // what stands in addresses comes after those
    const known = [...knownNames(doc)].reverse()
    for (const k of [...known.filter((x) => !x.area), ...known.filter((x) => x.area)]) {
      if (!fold(k.name).split(/[\s-]/).some((_, i, w) => w.slice(i).join(' ').startsWith(q))) continue
      for (const id of k.ids) if (!hits.some((h) => h.id === id)) hits.push({ words: k.ids.length > 1 ? displayName(getThing(doc, id)) : k.name, id })
      if (hits.length >= 6) break
    }
  }
  const change = (value: string, caret: number) => {
    setText(value)
    const m = /(?:^|\s)@([\p{L}\p{N} -]{0,30})$/u.exec(value.slice(0, caret))
    setAt(m ? { from: caret - m[1].length - 1, query: m[1] } : null)
    setActive(0)
  }
  const pick = (p: Picked) => {
    if (!at) return
    const before = text.slice(0, at.from) + p.words + ' ', next = before + text.slice(at.from + 1 + at.query.length).trimStart()
    setPicked([...picked, p])
    change(next, 0)
    setAt(null)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(before.length, before.length)
    })
  }
  const send = () => {
    if (!text.trim()) return
    let draft = newDraft(text), pos = 0
    for (const p of picked) {
      const from = text.indexOf(p.words, pos)
      if (from < 0) continue
      pos = from + p.words.length
      draft = linkWords(draft, { from, to: pos }, [p.id])
    }
    onSubmit(draft)
    change('', 0)
    setPicked([])
  }
  return (
    <div className="mx-3 mb-3 overflow-hidden rounded-2xl bg-foreground/[0.06] ring-1 ring-foreground/15 transition-shadow ring-inset focus-within:ring-2 focus-within:ring-[#34C759] dark:bg-foreground/10">
      <div className="flex items-end gap-2 py-1.5 pr-2 pl-3">
        <textarea
          ref={ref}
          name="search"
          autoComplete="off"
          rows={2}
          value={text}
          placeholder={placeholder}
          aria-label={placeholder}
          className="field-sizing-content min-h-14 flex-1 resize-none bg-transparent py-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          onChange={(e) => change(e.target.value, e.target.selectionStart)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault()
              setActive((active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length)
            } else if (e.key === 'Enter' && !e.shiftKey && (hits[active] || !touch() || e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              if (hits[active]) pick(hits[active])
              else send()
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              setAt(null)
            }
          }}
        />
        <button className={cn('flex size-8 shrink-0 items-center justify-center rounded-full transition-opacity', appleGreen, !text.trim() && 'opacity-30')} disabled={!text.trim()} title={tr('common.save')} aria-label={tr('common.save')} onClick={send}>
          <ArrowUp className="size-4.5" bold />
        </button>
      </div>
      {hits.length > 0 && (
        <ul className="border-t p-1">
          {hits.map((h, i) => (
            <li key={h.id}>
              <button className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm', i === active && 'bg-muted')} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(h)}>
                <MentionIcon id={h.id} size={24} />
                <span className="truncate">{nameOf(doc, h.id)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
