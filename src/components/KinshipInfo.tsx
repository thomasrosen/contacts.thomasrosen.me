import { Fragment } from 'react'
import { useApp } from '@/context'
import { relationOf, type Relation } from '@/model/kinship'
import { displayName, getThing, kindOf, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from './Grouped'

/**
 * How two people are related, read from the categories' types (parent/child, sibling, couple):
 * "Peter ist Onkel/Tante von Lena", the degree (§ 1589 BGB: generations to the shared ancestor
 * and back down) and through whom, or the steps between them if it is further. Without any known way
 * they are cousins of an unknown degree, like all people.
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

/** "Anna und Ben sind …" */
function Both({ a, b, are, what }: { a: string; b: string; are: string; what?: string }) {
  return (
    <p>
      <People ids={[a, b]} /> {are} {what && <span className="font-semibold">{what}</span>}
    </p>
  )
}

export function KinshipInfo({ a, b }: { a: string; b: string }) {
  const { doc } = useApp()
  if (kindOf(getThing(doc, a)) !== KIND.person || kindOf(getThing(doc, b)) !== KIND.person) return null
  const ab = relationOf(doc, a, b), ba = relationOf(doc, b, a)
  const named = (r: Relation) => (r.kind === 'blood' || r.kind === 'inlaw' ? r.name : '')
  return (
    <Group title="Verwandtschaft">
      <div className="grid gap-1 px-3 py-2.5 text-sm">
        {ab.kind === 'partner' && <Both a={a} b={b} are="sind ein Paar" />}
        {ab.kind === 'ex' && <Both a={a} b={b} are="waren ein Paar" />}
        {ab.kind === 'coparent' && <Both a={a} b={b} are="haben ein gemeinsames Kind" />}
        {ab.kind === 'unknown' && <Both a={a} b={b} are="sind" what="Cousin/Cousine unbekannten Grades" />}
        {ab.kind === 'far' && <Both a={a} b={b} are="sind" what={ab.name} />}
        {named(ab) &&
          (named(ab) === named(ba) ? (
            <Both a={a} b={b} are="sind" what={named(ab)} />
          ) : (
            [[a, b, ab] as const, [b, a, ba] as const].map(([x, y, r]) => (
              <p key={x}>
                <Person id={x} /> ist <span className="font-semibold">{named(r)}</span> von <Person id={y} />
              </p>
            ))
          ))}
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
        {ab.kind === 'inlaw' && (
          <p className="text-xs text-muted-foreground">
            Verschwägert über <People ids={ab.via} />
          </p>
        )}
        {ab.kind === 'far' &&
          ab.steps.map((s) => (
            <p key={s.from + s.to} className="text-xs text-muted-foreground">
              <Person id={s.from} /> {s.says} <Person id={s.to} />
            </p>
          ))}
      </div>
    </Group>
  )
}
