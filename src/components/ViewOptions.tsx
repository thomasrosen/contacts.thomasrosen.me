import { number, tr } from '@/i18n'
import { ChevronDown, Circle, CircleCheck, Eye, Layers } from '@/components/icons'
import { useApp } from '@/context'
import { useRef, useState, type ComponentProps, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react'
import { GlassButton } from '@/components/glass/GlassButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { HelpButton, HelpFoot } from './Help'

/*
 * How a view shows what it has: which kinds, in what order, how large. Each view has the button for it where its
 * other buttons are, and keeps this on the device. It has nothing to do with the search, which says what is shown at all.
 */

// a view takes every press on it as one on the drawing, also from a window that was opened in it
const stop = (e: SyntheticEvent) => e.stopPropagation()
const own = { onPointerDown: stop, onPointerMove: stop, onPointerUp: stop, onContextMenu: stop, onTouchStart: stop, onClick: stop, onWheel: stop }

/**
 * The button with the layers, and its window. `changed`: what is not as it was at first, each `true` or how many of a
 * kind; the button says how much that is, and `onReset` takes all of it back. `beside`: it stands in a column at the right.
 * `show`: only what is shown, with the eye; how it is shown has a button of its own next to it.
 */
export function ViewOptions({ changed, onReset, beside, show, help, className, children }: { /** the document that explains the view */ help: string; changed: (boolean | number)[]; onReset: () => void; beside?: boolean; show?: boolean; className?: string; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const [open, setOpen] = useState(false), { compact } = useApp()
  // a phone has no room for it next to the column
  const left = beside && !compact
  const n = changed.reduce<number>((sum, x) => sum + Number(x), 0)
  const title = show ? tr('viewOptions.show') : tr('viewOptions.title'), Icon = show ? Eye : Layers
  const label = !n ? title : show ? tr('viewOptions.show-changed', { n }) : tr('viewOptions.title-changed', { n })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<GlassButton />} className={cn('size-[var(--ctl,3rem)]', className)} title={label} aria-label={label}>
        <Icon className="size-5" />
        {n > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground tabular-nums">
            {number(n)}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent side={left ? 'left' : 'bottom'} align={left ? 'start' : 'end'} className={cn('w-96 max-w-[calc(100vw-1.5rem)] gap-0 overflow-hidden p-0', /* it begins at its button, not over the views at the top */ left && 'max-h-[calc(var(--available-height)-4rem)]')}>
        <div className="flex min-h-0 flex-col" {...own}>
          <div className="flex h-13 shrink-0 items-center justify-between gap-3 pr-2.5 pl-4">
            <h2 className="text-base font-semibold">{title}</h2>
            {n > 0 && (
              <button type="button" className="h-8 rounded-full bg-foreground/10 px-3 text-sm font-medium transition-colors hover:bg-foreground/20" onClick={onReset}>
                {tr('common.reset')}
              </button>
            )}
          </div>
          <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-2.5 pb-3">{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>
          <HelpFoot id={help} />
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Rows that can be pressed anywhere, each on a ground of its own, so that one sees it. */
export const pressRows = 'grid gap-1 [&>*]:rounded-xl [&>*]:bg-foreground/[0.07] [&>*]:transition-colors [&>*]:hover:bg-foreground/[0.13]'
/** Some that belong together. `badges`: a cloud of PickBadge instead of rows. */
export function OptionGroup({ title, help, badges, children }: { title?: string; /** the document that explains just this */ help?: string; badges?: boolean; children: ReactNode }) {
  return (
    <section>
      {title && (
        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
          {help && <HelpButton id={help} size="sm" className="-my-1" />}
        </div>
      )}
      <div className={badges ? 'flex flex-wrap gap-1.5' : pressRows}>{children}</div>
    </section>
  )
}

/** A button that does something, or opens a dropdown with `menu`. Who typed in a field goes on there when that closes. */
export function PickButton({ menu, ...props }: Omit<ComponentProps<'button'>, 'ref'> & { menu?: ReactNode }) {
  const field = useRef<HTMLElement>(null)
  if (!menu) return <button type="button" {...props} />
  return (
    <DropdownMenu onOpenChange={(open) => open && (field.current = document.activeElement?.closest<HTMLElement>('textarea,input') ?? null)}>
      <DropdownMenuTrigger {...props} />
      <DropdownMenuContent className="min-w-64" finalFocus={() => field.current ?? true}>{menu}</DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * One of several that are chosen or added with a tap: as wide as its name, so that many fit below each other in few
 * lines. `on`: it is switched on or off, which the circle and the green ground say; without it the tap does something else.
 */
export function PickBadge({ icon, label, extra, n, on, small, title, menu, onClick }: { icon?: ReactNode; label: ReactNode; extra?: ReactNode; /** how many have it */ n?: number; on?: boolean; /** lower, for a line that is only offered */ small?: boolean; title?: string; /** it opens a dropdown with this */ menu?: ReactNode; onClick?: (e: MouseEvent) => void }) {
  return (
    <span data-find className={cn('inline-flex rounded-full', small ? 'shrink-0' : 'max-w-full')}>
      <PickButton
        menu={menu}
        title={title}
        aria-label={small ? title : undefined}
        aria-pressed={on}
        className={cn('flex min-w-0 items-center gap-1.5 rounded-full pr-3.5 text-left text-sm font-medium transition-colors', small ? 'h-8' : 'h-9', on === undefined && !icon ? 'pl-3.5' : 'pl-2.5', on ? 'bg-[#30D158]/25 hover:bg-[#30D158]/35' : 'bg-foreground/[0.09] hover:bg-foreground/[0.16]')}
        onClick={onClick}
      >
        {on !== undefined && (on ? <CircleCheck className="size-4.5 shrink-0 text-[#30D158]" /> : <Circle className="size-4.5 shrink-0 text-muted-foreground" />)}
        {icon && <span className="flex shrink-0 justify-center leading-none text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
        <span className={cn('min-w-0 truncate', on === false && 'text-muted-foreground')}>{label}</span>
        {extra}
        {n !== undefined && <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{number(n)}</span>}
        {menu && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
      </PickButton>
    </span>
  )
}

/** The name of a switch with what it means below. */
export function OptionText({ title, hint }: { title: string; hint: string }) {
  return (
    <>
      <span className="block">{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </>
  )
}
