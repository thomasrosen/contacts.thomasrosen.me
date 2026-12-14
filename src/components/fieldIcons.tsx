import {
  AtSign,
  Building2,
  CalendarDays,
  Globe,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  Signature,
  Smile,
  StickyNote,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

/** Icon of each field, shown under "Feld hinzufügen". */
export const FIELD_ICONS: Record<string, LucideIcon> = {
  name: Building2,
  nickname: Smile,
  additionalName: UserRound,
  prefix: GraduationCap,
  suffix: Signature,
  adr: MapPin,
  tel: Phone,
  email: Mail,
  social: AtSign,
  url: Globe,
  date: CalendarDays,
  note: StickyNote,
}

const NAME_COLOR = '#8e8e93'
const FIELD_COLORS: Record<string, string> = {
  name: NAME_COLOR,
  nickname: NAME_COLOR,
  additionalName: NAME_COLOR,
  prefix: NAME_COLOR,
  suffix: NAME_COLOR,
  adr: '#ff9500',
  tel: '#34c759',
  email: '#007aff',
  social: '#ff2d55',
  url: '#5ac8fa',
  date: '#ff3b30',
  note: '#ffcc00',
}

/** Filled icon: white symbol on a small coloured tile (like iOS Settings). */
export function FieldIcon({ field }: { field: string }) {
  const Icon = FIELD_ICONS[field]
  if (!Icon) return null
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-[6px] text-white" style={{ background: FIELD_COLORS[field] ?? NAME_COLOR }}>
      <Icon className="size-3!" strokeWidth={2.5} />
    </span>
  )
}
