import type { PresenceState } from '@/hooks/useY'

export function PresenceDots({ who }: { who: PresenceState[] }) {
  if (!who.length) return null
  return (
    <span className="flex -space-x-1">
      {who.map((s, i) => (
        <span
          key={i}
          title={`${s.user!.name} schaut gerade hier`}
          className="inline-flex size-5 items-center justify-center rounded-full text-[10px] font-semibold text-white ring-2 ring-background"
          style={{ background: s.user!.color }}
        >
          {s.user!.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
    </span>
  )
}
