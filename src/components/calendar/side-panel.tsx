import { ChevronLeft, X } from '@/components/icons'
import { AnimatePresence, motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { spring } from './lib/motion'

export type SidePanelProps = {
  open: boolean
  onClose: () => void
  /** Narrow windows: a sheet from below; else a card at the right, above the calendar. */
  sheet: boolean
  title?: string
  /** One step back; without it there is no button. */
  onBack?: () => void
  /** A button at the right, beside the one that closes. */
  action?: ReactNode
  /** Which page is shown and how deep it lies: going deeper slides in from the right. */
  page: string
  depth?: number
  children: ReactNode
}

/** How much of the window the sheet covers when it opens. */
// eslint-disable-next-line react/only-export-components
export const SHEET = 0.55

const round = 'flex size-11 shrink-0 items-center justify-center rounded-full bg-black/5 transition-colors hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15'

function Pages({ title, onBack, onClose, action, page, depth = 0, children }: SidePanelProps) {
  const { t } = useI18n()
  const [shown, setShown] = useState({ page, depth, way: 0 })
  if (shown.page !== page) setShown({ page, depth, way: depth === shown.depth ? 0 : depth > shown.depth ? 1 : -1 })
  return (
    <>
      <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 p-3">
        <span className="flex">
          <AnimatePresence initial={false}>
            {onBack && (
              <motion.button key="back" type="button" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring} className={round} aria-label={t.back} onClick={onBack}>
                <ChevronLeft className="size-6" />
              </motion.button>
            )}
          </AnimatePresence>
        </span>
        <span className="max-w-48 truncate text-lg font-semibold">{title}</span>
        <span className="flex justify-end gap-2">
          {action}
          <button type="button" className={round} aria-label={t.close} onClick={onClose}>
            <X className="size-5" />
          </button>
        </span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={shown.way}>
          <motion.div
            key={page}
            custom={shown.way}
            variants={{ enter: (w: number) => ({ x: w * 90, opacity: 0 }), here: { x: 0, opacity: 1 }, leave: (w: number) => ({ x: w * -90, opacity: 0 }) }}
            initial="enter"
            animate="here"
            exit="leave"
            transition={spring}
            className="absolute inset-0 overflow-y-auto overscroll-contain pb-[calc(var(--bar-room,0px)+1rem)]"
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  )
}

/** What is open stands beside or above the calendar, never instead of it. */
export function SidePanel(props: SidePanelProps) {
  const { open, onClose, sheet } = props
  const [snap, setSnap] = useState<number | string | null>(SHEET)
  // the last content stays while the panel leaves
  const [kept, setKept] = useState(props)
  if (open && kept !== props) setKept(props)
  const content = <Pages {...(open ? props : kept)} />
  if (sheet) {
    return (
      <Drawer open={open} modal={false} disablePointerDismissal snapPoints={SNAPS} snapPoint={snap} onSnapPointChange={(p) => setSnap(p)} onOpenChange={(next, d) => (next ? undefined : d.reason === 'escape-key' || d.reason === 'swipe' || d.reason === 'close-press' ? onClose() : d.cancel())}>
        <DrawerContent
          className="bg-muted pr-(--safe-r) pl-(--safe-l) shadow-[0_-4px_24px_rgba(0,0,0,0.18)]"
          style={{ '--drawer-content-height': 'calc(var(--screen-h, 100dvh) - var(--safe-t, 0px) - 0.75rem)', '--drawer-content-max-height': 'none', borderTopWidth: 0, borderTopLeftRadius: 34, borderTopRightRadius: 34 } as React.CSSProperties}
        >
          <span aria-hidden className="pointer-events-none absolute top-1.5 left-1/2 z-10 h-1.5 w-9 -translate-x-1/2 rounded-full bg-foreground/25" />
          {content}
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <AnimatePresence>
      {open && (
        <motion.aside data-slot="side-panel" initial={{ x: 48, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 48, opacity: 0 }} transition={spring} className={cn('absolute top-3 right-3 bottom-3 z-20 flex w-[26rem] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-2xl bg-muted shadow-lg')}>
          {content}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
const SNAPS = [SHEET, 1]
