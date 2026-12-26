import { cva, type VariantProps } from 'class-variance-authority'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const noticeVariants = cva('rounded-xl p-3 text-sm', {
  variants: {
    tone: {
      danger: 'bg-destructive/10 text-destructive',
      warning: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
    },
  },
  defaultVariants: { tone: 'warning' },
})

/** A coloured box with something one should know: it was deleted, something is missing. */
export function Notice({ tone, className, children }: { className?: string; children: ReactNode } & VariantProps<typeof noticeVariants>) {
  return <p className={cn(noticeVariants({ tone }), className)}>{children}</p>
}
