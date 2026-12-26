import { tr } from '@/i18n'
import { useApp } from '@/context'
import { onlinePeople, type PresenceState } from '@/hooks/useY'

const sessionsLabel = (n: number) => (n > 1 ? tr('presence.n-sessions', { n }) : '')

/** One dot per person, however many sessions they have open. */
export function PresenceDots({ who }: { who: PresenceState[] }) {
  const { doc } = useApp()
  const people = onlinePeople(doc, who)
  if (!people.length) return null
  return (
    <span className="flex -space-x-1">
      {people.map((p) => (
        <span
          key={p.id}
          title={tr('presence.looking', { name: p.name, n: sessionsLabel(p.sessions.length) })}
          className="inline-flex size-5 items-center justify-center rounded-full text-3xs font-semibold text-white ring-2 ring-background"
          style={{ background: p.color }}
        >
          {p.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
    </span>
  )
}

/** "Thomas Rosen (2 Sitzungen), Anna" */
export function onlineList(people: ReturnType<typeof onlinePeople>) {
  return people.map((p) => p.name + sessionsLabel(p.sessions.length)).join(', ')
}
