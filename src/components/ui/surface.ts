import { cn } from 'cn'

/*
 * What floats over the app looks the same everywhere: menus, small windows, lists of suggestions.
 * One place for the corners, the shadow, how it comes and goes, and for the lines to choose from.
 */

/** A small window that comes out of what was tapped. */
export const menuSurface =
  'origin-(--transform-origin) rounded-xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95'

/** One line in it; bigger under a finger. */
export const menuRow = cn(
  "relative flex w-full cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  "pointer-coarse:min-h-11 pointer-coarse:gap-3 pointer-coarse:px-3 pointer-coarse:text-base pointer-coarse:[&_svg:not([class*='size-'])]:size-5",
)
export const menuLabel = 'px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground pointer-coarse:px-3 pointer-coarse:text-sm'
export const menuSeparator = 'mx-2 my-1 h-px bg-border pointer-coarse:mx-3'
