import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const iconButtonVariants = cva('flex shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-50', {
  variants: {
    size: {
      sm: 'size-6',
      default: 'size-8',
      lg: 'size-10',
    },
  },
  defaultVariants: { size: 'default' },
})

/** A quiet round button with only an icon, at the end of a line or a field. `title` says what it does, also to screen readers. */
export function IconButton({ size, title, className, ...props }: ComponentProps<'button'> & { title: string } & VariantProps<typeof iconButtonVariants>) {
  return <button type="button" title={title} aria-label={title} className={cn(iconButtonVariants({ size }), className)} {...props} />
}
