import { AtSign, Badge, Building, CalendarDays, GraduationCap, Languages, Link, Mail, MapPin, Phone, Smile, StickyNote, User, type IconType } from '@/components/icons'

const ICONS: Record<string, IconType> = {
  name: Building,
  nickname: Smile,
  additionalName: User,
  prefix: GraduationCap,
  suffix: Badge,
  adr: MapPin,
  tel: Phone,
  email: Mail,
  social: AtSign,
  url: Link,
  date: CalendarDays,
  lang: Languages,
  note: StickyNote,
}

/** Filled icon in the text colour, in front of a field's name. */
export function FieldIcon({ field }: { field: string }) {
  const Icon = ICONS[field]
  return Icon ? <Icon filled className="size-4! shrink-0" /> : null
}
