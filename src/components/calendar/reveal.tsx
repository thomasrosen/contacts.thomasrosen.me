import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { spring } from './lib/motion'

/** Lets something unfold where it is needed, and fold away again; what is below moves along. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring} className="overflow-hidden">
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
