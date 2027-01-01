import { Corner, X } from '@/components/icons'
import type { ReactNode } from 'react'
import { GlassButton } from '@/components/glass/GlassButton'
import { tintStyle, type GlassTint } from '@/components/glass/tint'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'

/*
 * The colours are those of the Mac, a little stronger: the glass makes them lighter. Small, so that they are no heavier than the title next to them; with the mouse over one of them, by the
 * keyboard, or where there is no mouse, both are as large as can be and say what they do. They grow as one
 * piece, so what is between them grows along. Each takes clicks in all of its half, so it does not run away
 * from the pointer while it grows.
 */
const pair =
  'flex w-14 gap-1 px-0.5 scale-[0.58] transition-[scale] duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover/dots:scale-100 group-has-focus-visible/dots:scale-100 [@media(hover:none)]:scale-100 motion-reduce:transition-none'
const dot =
  'size-6 p-0 [--glass-reach:6px] before:absolute before:-inset-x-0.5 before:-inset-y-[26px] first:before:-left-[22px] last:before:-right-[22px] group-hover/dots:before:-inset-y-2.5 group-hover/dots:first:before:-left-0.5 group-hover/dots:last:before:-right-0.5'
const sign = 'relative size-4 shrink-0 scale-50 opacity-0 transition-[opacity,scale] duration-150 group-hover/dots:scale-100 group-hover/dots:opacity-100 group-has-focus-visible/dots:scale-100 group-has-focus-visible/dots:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none'

function Dot({ tint, title, label = title, onClick, children }: { tint: GlassTint; title: string; label?: string; onClick?: () => void; children: ReactNode }) {
  return (
    <GlassButton tint={tint} /* so small, it has to be as strong over black as over white */ style={tintStyle(tint, true)} className={dot} title={title} aria-label={label} onClick={onClick}>
      {children}
    </GlassButton>
  )
}

/** Desktop, at the top left of a floating card, as on a window of the Mac: red closes it, green makes it the big one. As wide as one round button and a bit. */
export function WindowDots({ onClose, onExpand, className }: { onClose: () => void; /** left out: it can't be big */ onExpand?: () => void; className?: string }) {
  return (
    <span data-window-dots className={cn('group/dots flex h-11 w-14 shrink-0 items-center', className)}>
      <span className={pair}>
        <Dot tint="#ff4245" title={tr('sheetNav.close-esc')} label={tr('common.close')} onClick={onClose}>
          <X bold strokeWidth={80} strokeLinejoin="round" className={cn(sign, 'text-[#4d0005]')} />
        </Dot>
        {onExpand && (
          <Dot tint="#22b846" title={tr('sheetNav.full-screen')} onClick={onExpand}>
            {/* two filled corners, as on the Mac; there is no such symbol */}
            <span className={cn(sign, 'text-[#02380c] *:absolute *:size-[54%]')}>
              <Corner className="top-[11.5%] right-[11.5%] -scale-y-100" />
              <Corner className="bottom-[11.5%] left-[11.5%] -scale-x-100" />
            </span>
          </Dot>
        )}
      </span>
    </span>
  )
}
