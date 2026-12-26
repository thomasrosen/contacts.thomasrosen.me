import { useState } from 'react'
import { Check, Copy } from '@/components/icons'
import { buttonVariants } from '@/components/ui/button'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'

/** A value to copy; `short` stands on the button instead of the value. */
export function CopyRow({ label, value, short }: { label: string; value: string; short?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/60 py-1.5 pr-1.5 pl-3">
      <span className="min-w-0 text-muted-foreground">
        {label} {!short && <span className="block break-all text-foreground select-all">{value}</span>}
      </span>
      <button
        className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'shrink-0')}
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? tr('common.copied') : (short ?? tr('common.copy'))}
      </button>
    </div>
  )
}
