import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { Building, CalendarDays, Lightbulb, MapPin, User, type IconType } from '@/components/icons'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { changeKind, mayChangeKind } from '@/model/changeKind'
import { kindOf, thingIdOf } from '@/model/ops'
import { KIND, TYPES, type ThingType, type YThing } from '@/model/schema'
import { useUi } from '@/state/ui'
import { MenuHelp } from './Help'

const SHOWN: Record<ThingType, { label: string; icon: IconType }> = {
  [KIND.person]: { label: tr('common.person'), icon: User },
  [KIND.org]: { label: tr('common.org'), icon: Building },
  [KIND.place]: { label: tr('common.place'), icon: MapPin },
  [KIND.event]: { label: tr('common.event'), icon: CalendarDays },
  [KIND.topic]: { label: tr('common.thing'), icon: Lightbulb },
}

/**
 * The word below a name that says what something is. It looks like any other text there; a tap opens all types
 * to choose from. Who may not change it only reads it. `children`: what stands there instead of the type
 * ("Universität"); `quiet`: only there when it can be changed, where the page says by itself what it is.
 */
export function TypePicker({ thing, children, quiet, className }: { thing: YThing | undefined; children?: ReactNode; quiet?: boolean; className?: string }) {
  const { doc, user } = useApp(), kind = kindOf(thing) as ThingType, id = thingIdOf(thing)
  const text = children ?? SHOWN[kind]?.label
  if (!id || !mayChangeKind(thing, user)) return quiet || !text ? null : <span className={className}>{text}</span>
  const change = (to: ThingType) => {
    changeKind(doc, user, id, to)
    useUi.getState().retype(id, to)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-type-picker title={tr('type.change')} className={cn('-mx-1.5 -my-1 cursor-pointer rounded-md px-1.5 py-1 transition-colors hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none data-popup-open:bg-black/5 dark:hover:bg-white/10 dark:data-popup-open:bg-white/10', className)}>
        {text}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-52">
        <MenuRadioGroup value={kind} onValueChange={(to) => change(to as ThingType)}>
          {TYPES.map((type) => {
            const { label, icon: Icon } = SHOWN[type]
            return (
              <MenuRadioItem key={type} value={type} closeOnClick>
                <Icon /> {label}
              </MenuRadioItem>
            )
          })}
        </MenuRadioGroup>
        <MenuHelp id="types" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
