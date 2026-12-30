import { ordinal, tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { Fragment } from 'react'
import { useApp } from '@/context'
import { kinText, relationOf, stepText, type Relation } from '@/model/kinship'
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
      {i > 0 && (i === ids.length - 1 ? tr('common.and') : ', ')}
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
    <Group help="family" title={tr('kinship.title')}>
      <div className="grid gap-1 px-3 py-2.5 text-sm">
        {ab.kind === 'partner' && <Both a={a} b={b} are={tr('kinship.couple')} />}
        {ab.kind === 'ex' && <Both a={a} b={b} are={tr('kinship.were-couple')} />}
        {ab.kind === 'coparent' && <Both a={a} b={b} are={tr('kinship.child-together')} />}
        {ab.kind === 'unknown' && <Both a={a} b={b} are={tr('kinship.are')} what={tr('kinship.cousin-unknown')} />}
        {ab.kind === 'far' && <Both a={a} b={b} are={tr('kinship.are')} what={kinText(ab.name, 2)} />}
        {named(ab) &&
          (named(ab) === named(ba) ? (
            <Both a={a} b={b} are={tr('kinship.are')} what={kinText(named(ab), 2)} />
          ) : (
            [[a, b, ab] as const, [b, a, ba] as const].map(([x, y, r]) => (
              <p key={x}>
                <Person id={x} /> {trx('kinship.is-of', { x: <span className="font-semibold">{kinText(named(r))}</span> })} <Person id={y} />
              </p>
            ))
          ))}
        {ab.kind === 'blood' && (
          <p className="text-xs text-muted-foreground">
            {tr('kinship.degree', { degree: ordinal(ab.degree), x: ab.line === 'gerade' ? tr('kinship.direct-line') : tr('kinship.side-line') })}
            {ab.via.length > 0 && (
              <>
                {tr('kinship.shared')} <People ids={ab.via} />
              </>
            )}
          </p>
        )}
        {ab.kind === 'inlaw' && (
          <p className="text-xs text-muted-foreground">
            {tr('kinship.in-law-through')} <People ids={ab.via} />
          </p>
        )}
        {ab.kind === 'far' &&
          ab.steps.map((s) => (
            <p key={s.from + s.to} className="text-xs text-muted-foreground">
              <Person id={s.from} /> {stepText(s)} <Person id={s.to} />
            </p>
          ))}
      </div>
    </Group>
  )
}
