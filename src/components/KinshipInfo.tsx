import { Fragment } from 'react'
import { useApp } from '@/context'
import { relationOf, type Relation } from '@/model/kinship'
import { displayName, getThing, kindOf, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from './Grouped'

/**
 * How two people are related, read from the categories' types (parent/child, sibling, couple):
 * "Peter ist Onkel/Tante von Lena", the degree (§ 1589 BGB: generations to the shared ancestor
 * and back down) and through whom. Nothing when they aren't related.
 */
function Person({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const t = getThing(doc, id)
  return (
    <button data-person-menu={id} className="font-medium hover:underline" onClick={() => clickThing(id, false)}>
      {val(t, 'givenName') || displayName(t)}
    </button>
  )
}

function People({ ids }: { ids: string[] }) {
  return ids.map((id, i) => (
    <Fragment key={id}>
      {i > 0 && (i === ids.length - 1 ? ' und ' : ', ')}
      <Person id={id} />
    </Fragment>
  ))
}

export function KinshipInfo({ a, b }: { a: string; b: string }) {
  const { doc } = useApp()
  const ta = getThing(doc, a), tb = getThing(doc, b)
  if (kindOf(ta) !== KIND.person || kindOf(tb) !== KIND.person) return null
  const ab = relationOf(doc, a, b)
  if (!ab) return null
  const ba = relationOf(doc, b, a)
  const sentence = (x: string, y: string, r: Relation | null) =>
    r && r.kind !== 'partner' ? (
      <p>
        <Person id={x} /> ist <span className="font-semibold">{r.name}</span> von <Person id={y} />
      </p>
    ) : null
  return (
    <Group title="Verwandtschaft">
      <div className="grid gap-1 px-3 py-2.5 text-sm">
        {ab.kind === 'partner' ? (
          <p>
            <Person id={a} /> und <Person id={b} /> sind ein Paar
          </p>
        ) : ba && ba.kind !== 'partner' && ba.name === ab.name ? (
          <p>
            <Person id={a} /> und <Person id={b} /> sind <span className="font-semibold">{ab.name}</span>
          </p>
        ) : (
          <>
            {sentence(a, b, ab)}
            {sentence(b, a, ba)}
          </>
        )}
        {ab.kind === 'blood' && (
          <p className="text-xs text-muted-foreground">
            Verwandt im {ab.degree}. Grad ({ab.line === 'gerade' ? 'gerade Linie' : 'Seitenlinie'})
            {ab.via.length > 0 && (
              <>
                {' '}
                · gemeinsam: <People ids={ab.via} />
              </>
            )}
          </p>
        )}
        {ab.kind === 'inlaw' && <p className="text-xs text-muted-foreground">Verschwägert über <People ids={ab.via} /></p>}
      </div>
    </Group>
  )
}
