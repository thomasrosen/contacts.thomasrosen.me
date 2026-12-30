import { intoAreas } from '@/model/areas/route'
import { tr } from '@/i18n'
import { PickRow } from '@/components/ListRow'
import { Plus } from '@/components/icons'
import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { thingRank } from '@/model/fuzzy'
import { isFamilyCategory } from '@/model/closest'
import { areasOf, categoryFits, categoryOf, catSentence, collator, defaultDir, displayName, type EndKind, endKindOf, fitDir, fittingCategories, getThing, joinPair, kindOf, linksBetween, liveThings, UNSET_CATEGORY, val } from '@/model/ops'
import { usualCategory } from '@/model/orgTree'
import { KIND, type Direction } from '@/model/schema'
import { Segmented } from './calendar/segmented'
import { CategoryPicker } from './Categories'
import { DirectionRow } from './ConnectionDialog'
import { appleGreen } from './Grouped'
import { createNamed, thingSub } from './photo/things'
import { ThingAvatar } from './ThingAvatar'
import { HelpTitle } from './Help'

/** One side of a new connection: who it is (an id), or what it may be, chosen in the dialog. */
export type ConnectionEnd = string | EndKind[]
type Props = { ends: [ConnectionEnd, ConnectionEnd]; description?: string; /** a relative is added: only the categories of the family tree, and "related" until it is said how */ family?: boolean }

const TITLE: Record<EndKind, string> = { person: tr('common.person-add'), org: tr('common.org-add') }
const SEARCH: Record<EndKind, string> = { person: tr('connectionAdd.search-person'), org: tr('connectionAdd.search-org') }

/**
 * A new connection between any two ends, e.g. `['mira', ['org']]`, `[['person'], ['person']]`: how they
 * are connected (only categories that fit the two), and who is on the open side, from the address book
 * or new. Then it opens, to fill in role and dates.
 * description: replaces the question under the title (e.g. for several people at once)
 */
export function ConnectionAddDialog({ open, onOpenChange, ...props }: Props & { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <AddForm {...props} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** Only there while the dialog is open, so it starts empty each time. */
function AddForm({ ends, description, family, onClose }: Props & { onClose: () => void }) {
  const { doc, user, select } = useApp()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<(string | undefined)[]>([])
  const [kindChoice, setKindChoice] = useState<(EndKind | undefined)[]>([])
  const [categoryChoice, setCategory] = useState('')
  const [dirChoice, setDir] = useState<Direction>()

  const sides = ends.map((end, i) => {
    const id = typeof end === 'string' ? end : picked[i], t = id ? getThing(doc, id) : undefined
    const kind = t || typeof end === 'string' ? endKindOf(t) : (kindChoice[i] ?? end[0])
    return { i, id, kind, name: t && ((kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)) }
  })
  // the side being chosen now, and the other one
  const now = sides.find((s) => !s.id) ?? sides[1], other = sides[1 - now.i]
  const kinds = ends[now.i]
  // the person first when the other side is an organisation: "Anna arbeitet bei Firma"
  const [a, b] = sides[0].kind === 'org' && sides[1].kind === 'person' ? [sides[1], sides[0]] : sides

  const fits = (id: string) => categoryFits(categoryOf(doc, id), a.kind, b.kind)
  const kin = family ? fittingCategories(doc, a.kind, b.kind).filter(isFamilyCategory) : []
  const category = categoryChoice && (fits(categoryChoice).ab || fits(categoryChoice).ba) ? categoryChoice : (kin.find((c) => c.type === 'relative')?.id ?? usualCategory(doc, a.kind, b.kind, b.id))
  const cat = categoryOf(doc, category), allowed = fits(category)
  const dir = fitDir(cat, dirChoice ?? defaultDir(cat, a.kind, b.kind), allowed)

  const name = q.trim().replace(/\s+/g, ' ')
  const found = liveThings(doc, now.kind === 'org' ? KIND.org : KIND.person)
    .flatMap(([id, t]) => {
      const rank = id === other.id ? null : thingRank(t, q)
      return rank === null ? [] : [{ id, t, rank, name: displayName(t) }]
    })
    .sort((x, y) => x.rank - y.rank || collator.compare(x.name, y.name))
  const exact = found.some((x) => x.name.toLowerCase() === name.toLowerCase())

  const pick = (id: string, created = false) => {
    if (id === other.id) return
    if (!other.id) {
      setPicked(now.i ? [undefined, id] : [id])
      return setQ('')
    }
    const link = now === a ? joinPair(doc, user, id, other.id, category, dir) : joinPair(doc, user, other.id, id, category, dir)
    onClose()
    // someone new: straight into their editor, the banner there leads to the connection and back;
    // otherwise to the connection, to fill in role and dates
    if (created && now.kind === 'person') select({ kind: 'things', ids: [id], origin: { id: other.id, link } })
    else select({ kind: 'pair', a: other.id, b: id })
  }
  const about = () => {
    if (!other.name) return undefined
    if (family) return tr('connectionAdd.about-family', { name: other.name })
    if (other.kind === 'org') return now.kind === 'org' ? tr('connectionAdd.about-any', { name: other.name }) : tr('connectionAdd.about-org', { name: other.name })
    return now.kind === 'org' ? tr('connectionAdd.about-person', { name: other.name }) : tr('connectionAdd.about-any', { name: other.name })
  }
  // somebody new is made where the one they are connected with is
  const near = areasOf(other.id ? getThing(doc, other.id) : undefined)
  const text = description ?? about()
  const end = (s: typeof a) => s.name && <span className="max-w-2/5 min-w-0 text-muted-foreground wrap-break-word">{s.name}</span>

  return (
    <>
      <DialogHeader>
        <HelpTitle id={family ? 'family' : 'connections'}>{family ? tr('connectionAdd.family-title') : other.id ? TITLE[now.kind] : tr('common.connection-add')}</HelpTitle>
        {text && <DialogDescription>{text}</DialogDescription>}
      </DialogHeader>
      <div className="flex items-center gap-2 text-sm">
        {end(a)}
        <CategoryPicker className="min-w-0 flex-1" ends={[a.kind, b.kind]} only={family ? isFamilyCategory : undefined} value={category} onChange={setCategory} />
        {end(b)}
      </div>
      {/* reads differently from the two sides, and the other way round is not a category to pick ("Kind von") */}
      {cat.directed && !cat.reverse && allowed.ab && allowed.ba && (
        <div className="rounded-lg bg-muted/60 pb-2">
          <DirectionRow a={a.name || '…'} b={b.name || '…'} cat={cat} value={dir} allowed={allowed} onChange={setDir} />
          <p className="px-3 text-sm text-muted-foreground">{catSentence(cat, false, a.name || '…', b.name || '…', dir)}</p>
        </div>
      )}
      {typeof kinds !== 'string' && kinds.length > 1 && (
        <Segmented
          label={tr('common.type')}
          value={now.kind}
          options={kinds.map((k) => ({ value: k, label: k === 'org' ? tr('common.org') : tr('common.person') }))}
          onChange={(k) => setKindChoice(now.i ? [kindChoice[0], k] : [k, kindChoice[1]])}
        />
      )}
      <Input key={now.i} autoFocus placeholder={SEARCH[now.kind]} value={q} onChange={(e) => setQ(e.target.value)} />
      {/* a relative without saying how would not be one: the kind comes first */}
      <div className={cn('-mx-2 max-h-64 overflow-y-auto', family && category === UNSET_CATEGORY && 'pointer-events-none opacity-40')} inert={family && category === UNSET_CATEGORY}>
        {name && !exact && (
          <PickRow onClick={() => pick(intoAreas(doc, near, () => createNamed(doc, user, now.kind === 'org' ? KIND.org : KIND.person, name)), true)}>
            <span className={cn('flex size-7 shrink-0 items-center justify-center', now.kind === 'org' ? 'rounded-[22%]' : 'rounded-full', appleGreen)}>
              <Plus className="size-4" />
            </span>
            <span className="min-w-0 wrap-break-word">{tr('common.create-named', { name })}</span>
          </PickRow>
        )}
        {found.slice(0, 50).map((x) => {
          const sub = thingSub(doc, x.id)
          return (
            <PickRow key={x.id} onClick={() => pick(x.id)}>
              <ThingAvatar thing={x.t} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block wrap-break-word">{x.name}</span>
                {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
              </span>
              {other.id && linksBetween(doc, other.id, x.id).length > 0 && <span className="text-xs text-muted-foreground">{tr('connectionAdd.connected')}</span>}
            </PickRow>
          )
        })}
        {!found.length && !name && <p className="px-2 py-1.5 text-sm text-muted-foreground">{tr('connectionAdd.empty')}</p>}
      </div>
    </>
  )
}
