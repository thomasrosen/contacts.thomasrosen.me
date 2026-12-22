import { Briefcase, Gift, HeartPulse, House, Music, PartyPopper, Plane, Star, TreePalm, Utensils, Volleyball, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import type { EventIconName } from './lib/types'

// eslint-disable-next-line react/only-export-components
export const EVENT_ICONS: Record<EventIconName, LucideIcon> = {
  birthday: Gift,
  holiday: TreePalm,
  party: PartyPopper,
  travel: Plane,
  food: Utensils,
  work: Briefcase,
  sport: Volleyball,
  music: Music,
  health: HeartPulse,
  home: House,
  star: Star,
}

/** What kind of event it is, as a symbol in a circle of its calendar's colour (`--cal`). `plain`: without the circle. */
export function EventIcon({ name, plain, className }: { name: EventIconName; plain?: boolean; className?: string }) {
  const Icon = EVENT_ICONS[name], label = useI18n().t.icons[name]
  if (plain) return <Icon data-slot="event-icon" aria-label={label} className={cn('size-3 shrink-0', className)} strokeWidth={2.5} />
  return (
    <span data-slot="event-icon" className={cn('flex size-4 shrink-0 items-center justify-center rounded-full bg-(--cal) text-white', className)}>
      <Icon aria-label={label} className="size-[62%]" strokeWidth={2.5} />
    </span>
  )
}
