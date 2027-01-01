import type { ComponentProps } from 'react'
import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { cn } from 'cn'
import { Check, ChevronRight, Minus } from '@/components/icons'
import { GlassPane, glassMenu } from '@/components/glass/Glass'
import { liftOver } from '@/components/lift'
import { useCollisionPadding } from '@/lib/safeArea'
import { useMenuHome } from '@/lib/topLayer'
import { Curtain } from '@/lib/curtain'
import { menuLabel, menuRow, menuSeparator } from './surface'

/*
 * Every menu of the app. A menu opens in one of two ways: from a button (DropdownMenu) or where one
 * right-clicks or holds (ContextMenu). What is in it is the same in both (MenuItem …), so all look alike.
 */

const box = cn(glassMenu, 'z-50 origin-(--transform-origin)')
const surface = 'max-h-(--available-height) min-w-32 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5'
/** a mark at the right end says which one is chosen */
const chosen = 'pr-8 pointer-coarse:pr-10'

type Place = Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>

export const DropdownMenu = (props: MenuPrimitive.Root.Props) => <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />
export const DropdownMenuTrigger = (props: MenuPrimitive.Trigger.Props) => <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
export function DropdownMenuContent({ align = 'start', alignOffset = 0, side = 'bottom', sideOffset = 6, sub, className, children, ...props }: MenuPrimitive.Popup.Props & Place & { /** it opened out of another menu, which stays in reach */ sub?: boolean }) {
  return (
    <MenuPrimitive.Portal container={useMenuHome()}>
      {!sub && <MenuPrimitive.Backdrop render={(p, { open }) => <Curtain {...p} open={open} />} />}
      <MenuPrimitive.Positioner collisionPadding={useCollisionPadding()} className="isolate z-50 outline-none" align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup data-slot="menu-content" className={box} {...props}>
          <GlassPane className={cn(surface, 'w-(--anchor-width)', className)}>{children}</GlassPane>
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

export const ContextMenu = (props: ContextMenuPrimitive.Root.Props) => <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />
export const ContextMenuTrigger = (props: ContextMenuPrimitive.Trigger.Props) => <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />
/** What was pressed stands beside it while it is open (lift.ts). */
export function ContextMenuContent({ align = 'start', alignOffset = 4, side = 'right', sideOffset = 0, className, children, ...props }: MenuPrimitive.Popup.Props & Place) {
  return (
    <ContextMenuPrimitive.Portal container={useMenuHome()}>
      <ContextMenuPrimitive.Backdrop render={(p, { open }) => <Curtain {...p} open={open} />} />
      <ContextMenuPrimitive.Positioner collisionPadding={useCollisionPadding()} className="isolate z-50 outline-none" align={align} alignOffset={alignOffset} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup ref={liftOver} data-slot="menu-content" className={box} {...props}>
          <GlassPane className={cn(surface, className)}>{children}</GlassPane>
        </MenuPrimitive.Popup>
      </ContextMenuPrimitive.Positioner>
    </ContextMenuPrimitive.Portal>
  )
}

export const MenuGroup = (props: MenuPrimitive.Group.Props) => <MenuPrimitive.Group data-slot="menu-group" {...props} />
export const MenuLabel = ({ className, ...props }: MenuPrimitive.GroupLabel.Props) => <MenuPrimitive.GroupLabel data-slot="menu-label" className={cn(menuLabel, className)} {...props} />
export const MenuSeparator = ({ className, ...props }: MenuPrimitive.Separator.Props) => <MenuPrimitive.Separator data-slot="menu-separator" className={cn(menuSeparator, className)} {...props} />

export function MenuItem({ className, variant = 'default', ...props }: MenuPrimitive.Item.Props & { variant?: 'default' | 'destructive' }) {
  return (
    <MenuPrimitive.Item
      data-slot="menu-item"
      data-variant={variant}
      className={cn(menuRow, 'data-[variant=destructive]:text-destructive data-[variant=destructive]:data-highlighted:bg-destructive/10 dark:data-[variant=destructive]:data-highlighted:bg-destructive/20', className)}
      {...props}
    />
  )
}

/** `mixed`: only some of what it stands for is chosen, a dash says so. */
export function MenuCheckboxItem({ className, mixed, children, ...props }: MenuPrimitive.CheckboxItem.Props & { mixed?: boolean }) {
  return (
    <MenuPrimitive.CheckboxItem data-slot="menu-checkbox-item" className={cn(menuRow, chosen, className)} {...(mixed ? { 'aria-checked': 'mixed' } : {})} {...props}>
      <span className="pointer-events-none absolute right-2 flex items-center justify-center">
        {mixed && <Minus />}
        <MenuPrimitive.CheckboxItemIndicator>
          <Check />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </MenuPrimitive.CheckboxItem>
  )
}

export const MenuRadioGroup = (props: MenuPrimitive.RadioGroup.Props) => <MenuPrimitive.RadioGroup data-slot="menu-radio-group" {...props} />
export function MenuRadioItem({ className, children, ...props }: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem data-slot="menu-radio-item" className={cn(menuRow, chosen, className)} {...props}>
      <span className="pointer-events-none absolute right-2 flex items-center justify-center">
        <MenuPrimitive.RadioItemIndicator>
          <Check />
        </MenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </MenuPrimitive.RadioItem>
  )
}

export const MenuSub = (props: MenuPrimitive.SubmenuRoot.Props) => <MenuPrimitive.SubmenuRoot data-slot="menu-sub" {...props} />
export function MenuSubTrigger({ className, children, ...props }: MenuPrimitive.SubmenuTrigger.Props) {
  return (
    <MenuPrimitive.SubmenuTrigger data-slot="menu-sub-trigger" className={cn(menuRow, 'data-popup-open:bg-accent data-popup-open:text-accent-foreground', className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" />
    </MenuPrimitive.SubmenuTrigger>
  )
}
export const MenuSubContent = ({ align = 'start', alignOffset = -3, side = 'right', className, ...props }: ComponentProps<typeof DropdownMenuContent>) => (
  <DropdownMenuContent sub data-slot="menu-sub-content" className={cn('w-auto min-w-24', className)} align={align} alignOffset={alignOffset} side={side} sideOffset={0} {...props} />
)
