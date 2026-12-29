import { useLayoutEffect, useRef, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/**
 * A one-line field whose text wraps instead of being cut off: no line breaks can be typed, but the
 * field grows with its text. `highlight` draws the text (same characters, only colours) under the
 * transparent field, e.g. to tell the parts of a template apart. `before` stands in front of the text like its first words, and wraps with it.
 */
export function WrapInput({
  value,
  onValue,
  highlight,
  before,
  className,
  wrapperClassName,
  inputRef,
  onKeyDown,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onValue: (v: string) => void
  highlight?: ReactNode
  /** inline elements; what can be pressed needs `pointer-events-auto` */
  before?: ReactNode
  /** text style, used by the field and by what is drawn under it */
  className?: string
  wrapperClassName?: string
  inputRef?: Ref<HTMLTextAreaElement>
}) {
  const text = cn('col-start-1 row-start-1 min-w-0 py-1 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]', className)
  const words = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null)
  const inline = before !== undefined
  // the real field begins where the drawn text does: that many lines down, and that far to the right
  useLayoutEffect(() => {
    const drawn = words.current?.parentElement, field = box.current?.querySelector('textarea')
    if (!inline || !drawn || !field) return
    const place = () => {
      const first = document.createRange(), from = drawn.getBoundingClientRect()
      first.setStart(words.current!.firstChild!, 0)
      first.setEnd(words.current!.firstChild!, 1)
      const at = first.getClientRects()[0]
      if (!at || !drawn.offsetWidth) return
      // glass that is being pressed is scaled
      const scale = from.width / drawn.offsetWidth, line = parseFloat(getComputedStyle(drawn).lineHeight)
      field.style.paddingTop = `${Math.floor((at.top + at.height / 2 - from.top) / scale / line) * line}px`
      field.style.textIndent = `${(at.left - from.left) / scale}px`
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(drawn)
    return () => ro.disconnect()
  })
  return (
    <div ref={box} className={cn('grid min-w-0', wrapperClassName)}>
      {/* sets the height; the zero-width space keeps an empty field one line high */}
      <div aria-hidden={!inline || undefined} className={cn(text, 'pointer-events-none', inline ? 'relative z-1' : !highlight && 'invisible')}>
        {before}
        <span ref={words} aria-hidden className={cn(inline && !highlight && 'invisible')}>
          {(value && highlight) || value || props.placeholder}
          {'\u200b'}
        </span>
      </div>
      <textarea
        ref={inputRef}
        rows={1}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...props}
        className={cn(text, 'h-full w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground/60', highlight && value && 'text-transparent caret-foreground')}
        value={value}
        onChange={(e) => onValue(e.target.value.replace(/\s*\n\s*/g, ''))}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          // whoever uses it decided about it already
          if (e.defaultPrevented) return
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
      />
    </div>
  )
}
