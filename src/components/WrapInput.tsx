import type { ReactNode, Ref, TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/**
 * A one-line field whose text wraps instead of being cut off: no line breaks can be typed, but the
 * field grows with its text. `highlight` draws the text (same characters, only colours) under the
 * transparent field, e.g. to tell the parts of a template apart.
 */
export function WrapInput({
  value,
  onValue,
  highlight,
  className,
  wrapperClassName,
  inputRef,
  onKeyDown,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onValue: (v: string) => void
  highlight?: ReactNode
  /** text style, used by the field and by what is drawn under it */
  className?: string
  wrapperClassName?: string
  inputRef?: Ref<HTMLTextAreaElement>
}) {
  const text = cn('col-start-1 row-start-1 min-w-0 py-1 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]', className)
  return (
    <div className={cn('grid min-w-0', wrapperClassName)}>
      {/* sets the height; the zero-width space keeps an empty field one line high */}
      <div aria-hidden className={cn(text, 'pointer-events-none', !highlight && 'invisible')}>
        {(value && highlight) || value || props.placeholder}
        {'\u200b'}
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
