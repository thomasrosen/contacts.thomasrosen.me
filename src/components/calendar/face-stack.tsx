import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import type { CalendarPerson } from './lib/types'

const initials = (name: string) => name.split(' ').map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('')

export function Face({ person, size = 24, className }: { person: CalendarPerson; size?: number; className?: string }) {
  return (
    <Avatar title={person.name} style={{ width: size, height: size, fontSize: size * 0.38 }} className={cn('after:hidden', person.status === 'no' && 'opacity-40 grayscale', className)}>
      {person.image && <AvatarImage src={person.image} alt="" />}
      {/* like the pictures in the address book: white initials on a grey gradient */}
      <AvatarFallback className="bg-linear-to-b from-zinc-400 to-zinc-500 text-[1em] font-semibold text-white dark:from-zinc-500 dark:to-zinc-600">{initials(person.name)}</AvatarFallback>
    </Avatar>
  )
}

/** Who is there: the first few faces and how many more. They fan out under the pointer. */
export function FaceStack({ people, max = 4, size = 24, className }: { people: CalendarPerson[]; max?: number; size?: number; className?: string }) {
  const shown = people.length > max + 1 ? people.slice(0, max) : people
  const more = people.length - shown.length
  return (
    <span data-slot="face-stack" className={cn('group/faces flex items-center', className)} title={people.map((p) => p.name).join(', ')}>
      {shown.map((p, i) => (
        <Face key={p.id} person={p} size={size} className={cn('ring-2 ring-background transition-[margin] duration-300 ease-(--cal-ease)', i && '-ml-1.5 group-hover/faces:ml-0.5')} />
      ))}
      {more > 0 && (
        <span className="relative z-[1] -ml-1.5 flex items-center justify-center rounded-full bg-muted font-semibold text-foreground/75 tabular-nums ring-2 ring-background transition-[margin] duration-300 ease-(--cal-ease) group-hover/faces:ml-0.5" style={{ height: size, minWidth: size, fontSize: size * 0.4, padding: '0 0.4em' }}>
          +{more}
        </span>
      )}
    </span>
  )
}
