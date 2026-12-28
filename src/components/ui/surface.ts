import { cn } from 'cn'

/*
 * What floats over the app looks the same everywhere: menus, small windows, lists of suggestions.
 * Its glass, its corners and how it comes and goes are in glass/Glass.tsx (glassMenu, GlassPane), the lines
 * to choose from are here.
 */

/** One line in it; bigger under a finger. */
export const menuRow = cn(
  "relative flex w-full cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  "pointer-coarse:min-h-11 pointer-coarse:gap-3 pointer-coarse:px-3 pointer-coarse:text-base pointer-coarse:[&_svg:not([class*='size-'])]:size-5",
)
export const menuLabel = 'px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground pointer-coarse:px-3 pointer-coarse:text-sm'
export const menuSeparator = 'mx-2 my-1 h-px bg-border pointer-coarse:mx-3'
