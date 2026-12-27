import { Glass as LibraryGlass } from '@samasante/liquid-glass'
import type { ComponentType } from 'react'
import { bends } from '@/components/glass/lens'
import type { GlassKind } from '@/components/glass/Glass'
import type { Key } from '@/i18n'
import { cn } from '@/lib/utils'

/* What can be compared. Each only draws the ground; what stands on it is the same everywhere. */

const under = 'pointer-events-none absolute inset-0 -z-1 rounded-[inherit]'

/** `floatSurface` (MainViewSwitch) and `menuSurface` (ui/surface) as they are in the app, only that they follow the switch for light and dark here. */
const Today = ({ kind }: { kind: GlassKind }) => (
  <span className={cn(under, kind === 'clear' ? 'bg-float shadow-lg after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-[light-dark(transparent,rgb(255_255_255/0.1))] after:ring-inset' : 'bg-popover shadow-lg ring-1 ring-foreground/10')} />
)

/** `PlaySign` (doc/FileTile): the same grey, blur and rim, for any shape. */
const LikePlay = () => (
  <>
    <span className={cn(under, 'bg-[rgb(140_140_140/0.4)] shadow-[0_0_4px_rgb(0_0_0/0.12)] backdrop-blur-[5px]')} />
    <span className={cn(under, 'bg-[linear-gradient(to_right,rgb(0_0_0/0.13),transparent_0.75rem,transparent_calc(100%-0.75rem),rgb(0_0_0/0.13))]')} />
    <span className={cn(under, 'border border-transparent bg-[linear-gradient(rgb(255_255_255/0.44),rgb(255_255_255/0.24)_14%,transparent_27%,rgb(0_0_0/0.17)_42%,rgb(0_0_0/0.17)_58%,transparent_73%,rgb(255_255_255/0.24)_86%,rgb(255_255_255/0.44))] bg-origin-border [mask:linear-gradient(#000_0_0)_padding-box_exclude,linear-gradient(#000_0_0)]')} />
  </>
)

/** The library that bends what is behind it in Chrome and, without a copy of the page, only blurs in Safari and Firefox. */
const Library = ({ kind }: { kind: GlassKind }) => (
  <span className={cn(under, 'grid')}>
    <LibraryGlass optics={{ frost: kind === 'clear' ? 2 : 14, saturate: 1.8 }} className="rounded-[inherit]" style={{ background: kind === 'clear' ? 'light-dark(rgb(250 250 250 / 0.5), rgb(54 54 56 / 0.69))' : 'light-dark(rgb(250 250 250 / 0.76), rgb(54 54 56 / 0.8))' }}><span className="block size-full" /></LibraryGlass>
  </span>
)

export type Look = { id: string; name: Key; surface?: ComponentType<{ kind: GlassKind }>; still?: boolean; ink?: string; /** as browsers show it that can't bend */ flat?: boolean }
export const LOOKS: Look[] = [
  { id: 'today', name: 'showcase.glass-today', surface: Today, still: true },
  { id: 'play', name: 'showcase.glass-play', surface: LikePlay, ink: '#fff' },
  { id: 'liquid', name: 'showcase.glass-liquid' },
  ...(bends ? [{ id: 'flat', name: 'showcase.glass-flat', flat: true } as const] : []),
  { id: 'library', name: 'showcase.glass-library', surface: Library },
]
