import { tr } from '@/i18n'
import { useApp } from '@/context'
import { useFieldPresence } from '@/hooks/useFieldPresence'
import { personColor } from '@/model/colors'
import { whoName } from '@/model/ops'

/** Small name tags of the people editing this field right now, in their colour. */
export function FieldPeople({ field, className }: { field: string | undefined; className?: string }) {
  const { doc, provider } = useApp()
  const people = useFieldPresence(provider.awareness, field)
  if (!people.length) return null
  return (
    <span className={className ?? 'pointer-events-none absolute -top-2 right-0 flex gap-0.5'}>
      {people.map((p) => {
        const known = whoName(doc, p.id)
        const name = known === '?' ? p.name : known
        return (
          <span
            key={p.id}
            title={tr('fieldPeople.editing', { name })}
            className="max-w-28 truncate rounded px-1 text-3xs leading-4 font-semibold text-white"
            style={{ background: personColor(p.id) }}
          >
            {name.split(' ')[0]}
          </span>
        )
      })}
    </span>
  )
}
