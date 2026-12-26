import { tr } from '@/i18n'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The dashed frame over the area a dragged file would go to; `label` empty: not shown. */
export function DropFrame({ icon, label, dark, className }: { icon: ReactNode; label: string; dark?: boolean; className?: string }) {
  return (
    <AnimatePresence>
      {label && (
        <motion.div
          key="drop"
          data-drop-frame
          className={cn('pointer-events-none absolute inset-0 z-50 p-3', dark ? 'bg-black/70' : 'bg-background/85 backdrop-blur-sm', className)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          <div
            className={cn(
              'flex size-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed px-6 text-center [&_svg]:size-8',
              dark ? 'border-white/50 text-white' : 'border-primary/60 text-primary',
            )}
          >
            {icon}
            <p className="text-sm font-medium">{label}</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** What came of a drop, at the bottom of its area; goes away by itself or with a tap. */
export function DropNote({ text, error, className, onClose }: { text: string; error?: boolean; className?: string; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 6000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])
  return (
    <button
      role="status"
      className={cn('absolute bottom-3 z-50 rounded-xl px-3 py-2 text-left text-sm shadow-lg', error ? 'bg-destructive text-white' : 'bg-popover text-popover-foreground ring-1 ring-foreground/10', className ?? 'inset-x-3')}
      onClick={onClose}
      title={tr('common.hide')}
    >
      {text}
    </button>
  )
}
