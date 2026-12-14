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

/** Icon of each field, shown under "Feld hinzufügen" and on the shortcut buttons. */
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
