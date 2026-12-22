import { motion } from 'motion/react'
import { useId } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { spring } from './lib/motion'

/** One of a few, side by side; the white field slides to the chosen one. */
export function Segmented<T extends string>({ value, options, onChange, label, className }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string; className?: string }) {
  const id = useId()
  return (
    <ToggleGroup data-slot="segmented" aria-label={label} spacing={0} value={[value]} onValueChange={([v]) => v && onChange(v as T)} className={cn('h-9 w-full rounded-full bg-muted p-0.5', className)}>
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className="relative h-8 min-w-0 flex-1 rounded-full! px-1! text-[13px] hover:bg-transparent aria-pressed:bg-transparent">
          {o.value === value && <motion.span layoutId={id} transition={spring} className="absolute inset-0 rounded-full bg-background shadow-xs dark:bg-white/15" />}
          <span className={cn('relative truncate transition-colors duration-300', o.value !== value && 'text-muted-foreground')}>{o.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
