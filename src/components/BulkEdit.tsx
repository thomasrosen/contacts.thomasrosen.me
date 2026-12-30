import { tr } from '@/i18n'
import { Info } from '@/components/icons'
import { useMemo, useRef, useState, type RefObject } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Ctx, useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { fieldsFor } from '@/model/fields'
import {
  addLink,
  addProp,
  createThing,
  dirRelative,
  displayName,
  endKindOf,
  findOrCreateOrg,
  getThing,
  kindOf,
  linksBetween,
  linksOf,
  propsOf,
  propValue,
  setLinkCategory,
  setVal,
  softDeleteThing,
  val,
  type Link,
  addDetail,
  detailOf,
  detailVal,
} from '@/model/ops'
import { KIND, type YProp } from '@/model/schema'
import { CategoryPicker } from './Categories'
import { AddRow, Group, RemoveButton } from './Grouped'
import { LinkDetailRows } from './LinkDetails'
import { ConnectionAddDialog } from './ConnectionAdd'
import { ListGroup } from './ThingEditor'
import { ThingAvatar } from './ThingAvatar'

/** Bookkeeping of a prop: never copied, the copy gets its own. */
const OWN_FIELDS = new Set(['key', 'value', 'label', 'comment', 'order', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletedAt', 'deletedBy', 'history'])

/** What a prop says (value, label, comment and its other plain fields like address parts, level, dates). */
function contentOf(p: YProp) {
  const extra: Record<string, string> = {}
  for (const [k, v] of p.entries()) if (!OWN_FIELDS.has(k) && typeof v === 'string' && v) extra[k] = v
  return { value: propValue(p), label: (p.get('label') as string) || undefined, comment: (p.get('comment') as string) || undefined, extra }
}
const sigOf = (key: string, c: ReturnType<typeof contentOf>) =>
  JSON.stringify([key, c.value.trim().toLowerCase(), c.label ?? '', Object.entries(c.extra).sort(([a], [b]) => a.localeCompare(b))])
const isEmpty = (c: ReturnType<typeof contentOf>) => !c.value.trim() && !Object.keys(c.extra).length

const BULK_KEYS = ['adr', 'lang'] as const
const LINK_KEYS = ['role', 'start', 'end'] as const

/**
 * Adds what was entered on the draft person to every one of `ids`: its places and languages, and
 * its connections to organisations (organisations made in the draft are created once). Only adds;
 * what someone already has exactly like that is skipped.
 */
function applyDraft(doc: Y.Doc, user: string, draft: Y.Doc, templateId: string, ids: string[]) {
  const template = getThing(draft, templateId)
  if (!template) return
  const props = BULK_KEYS.flatMap((key) => propsOf(template, key).map(([, p]) => ({ key, c: contentOf(p) }))).filter((x) => !isEmpty(x.c))
  const orgLinks = linksOf(draft, templateId).filter((l) => kindOf(getThing(draft, l.from === templateId ? l.to : l.from)) === KIND.org)
  const orgIds = new Map<string, string>()
  const orgIn = (draftOrg: string) => {
    if (!orgIds.has(draftOrg)) orgIds.set(draftOrg, getThing(doc, draftOrg) ? draftOrg : findOrCreateOrg(doc, user, displayName(getThing(draft, draftOrg))))
    return orgIds.get(draftOrg)!
  }
  doc.transact(() => {
    for (const id of ids) {
      const t = getThing(doc, id)
      if (!t) continue
      const have = new Set(propsOf(t).map(([, p]) => sigOf(p.get('key') as string, contentOf(p))))
      for (const { key, c } of props) {
        const sig = sigOf(key, c)
        if (have.has(sig)) continue
        have.add(sig)
        addProp(doc, user, t, key, c)
      }
      for (const l of orgLinks) {
        const org = orgIn(l.from === templateId ? l.to : l.from)
        const details = LINK_KEYS.map((k) => detailVal(l.t, k))
        const same = linksBetween(doc, id, org).some((x) => x.category === l.category && LINK_KEYS.every((k, i) => detailVal(x.t, k) === details[i]))
        if (same) continue
        const nt = getThing(doc, addLink(doc, user, id, org, l.category, dirRelative(l, templateId)))!
        for (const k of LINK_KEYS) {
          const p = detailOf(l.t, k)?.[1]
          if (p) addDetail(doc, user, nt, k, contentOf(p))
        }
        const note = val(l.t, 'note')
        if (note.trim()) setVal(doc, user, nt, 'note', note)
      }
    }
  })
}

/** Just pictures (wrapped in a button where it is shown): everyone chosen, side by side without overlapping: from four on in two staggered rows (five: three above two, the lower row in the gaps), the rest as "+N". */
export function AvatarCluster({ ids }: { ids: string[] }) {
  const { doc } = useApp()
  // up to 8: big; more: smaller, so two rows of 6 still fit on a phone (then "+N")
  const many = ids.length > 8
  const size = many ? 44 : 56
  const max = many ? 12 : 8
  const shown = ids.length > max ? ids.slice(0, max - 1) : ids
  const rest = ids.length - shown.length
  const cells: (string | number)[] = rest ? [...shown, rest] : shown
  const perRow = cells.length <= 3 ? cells.length : Math.ceil(cells.length / 2)
  const rows = [cells.slice(0, perRow), cells.slice(perRow)].filter((r) => r.length)
  const gap = Math.round(size * 0.1)
  // honeycomb: the lower row sits in the gaps of the upper one (as long as the upper one, it moves half a step), as close as the circles allow
  const rowStep = Math.ceil(((size + gap) * Math.sqrt(3)) / 2)
  return (
    <div className="flex flex-col items-center">
      {rows.map((row, ri) => (
        <div key={ri} className="flex justify-center" style={{ gap, marginTop: ri ? rowStep - size : 0, translate: ri && row.length === rows[0].length ? `${(size + gap) / 2}px` : undefined }}>
          {row.map((c) => (
            <div key={typeof c === 'string' ? c : 'rest'} className="relative rounded-full">
              {typeof c === 'string' ? (
                <ThingAvatar thing={getThing(doc, c)} size={size} />
              ) : (
                <span className="flex items-center justify-center rounded-full bg-background text-sm font-semibold text-muted-foreground" style={{ width: size, height: size }}>
                  +{c}
                </span>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** One organisation on the draft: kind of connection, role, period; a remove button in front. */
function OrgDraftCard({ l, templateId }: { l: Link; templateId: string }) {
  const { doc, user } = useApp()
  const orgId = l.from === templateId ? l.to : l.from
  const org = getThing(doc, orgId)
  return (
    <Group>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <RemoveButton title={tr('bulkEdit.org-remove')} onClick={() => softDeleteThing(doc, user, l.id)} />
        <ThingAvatar thing={org} size={28} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{displayName(org)}</span>
      </div>
      <div className="px-3 py-2.5">
        <CategoryPicker className="w-full" ends={['person', endKindOf(org)]} value={l.category} onChange={(id) => setLinkCategory(doc, user, l, id)} />
      </div>
      <LinkDetailRows l={l} target="org" />
    </Group>
  )
}

/** The dialog's body, inside the draft document (see BulkEditDialog). */
function DraftEditor({ templateId, count }: { templateId: string; count: number }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const [orgOpen, setOrgOpen] = useState(false)
  const t = getThing(doc, templateId)
  if (!t) return null
  const fields = fieldsFor(KIND.person)
  const add = (key: string) => setLastAdded(addProp(doc, user, t, key, { label: key === 'adr' ? fields.adr.labels?.[0] : undefined }))
  const orgLinks = linksOf(doc, templateId).filter((l) => kindOf(getThing(doc, l.from === templateId ? l.to : l.from)) === KIND.org)
  const section = (key: 'adr' | 'lang', title: string, addLabel: string) => (
    <>
      <h3 className="mx-3 mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {propsOf(t, key).length ? (
        <ListGroup id={templateId} thing={t} def={fields[key]} always={false} lastAdded={lastAdded} onAdd={setLastAdded} />
      ) : (
        <Group>
          <AddRow label={addLabel} onClick={() => add(key)} />
        </Group>
      )}
    </>
  )
  return (
    <>
      {section('adr', tr('common.places'), tr('common.place-add'))}
      {section('lang', tr('common.languages'), tr('bulkEdit.language-add'))}
      <h3 className="mx-3 mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('common.orgs')}</h3>
      {orgLinks.map((l) => (
        <OrgDraftCard key={l.id} l={l} templateId={templateId} />
      ))}
      <Group>
        <AddRow label={tr('common.org-add')} onClick={() => setOrgOpen(true)} />
      </Group>
      <ConnectionAddDialog ends={[templateId, ['org']]} open={orgOpen} onOpenChange={setOrgOpen} description={tr('bulkEdit.orgs-about', { count })} />
    </>
  )
}

/**
 * Add places, languages and organisations to several people at once. Everything is first entered
 * on a draft person in a copy of the address book (so the same fields, suggestions and pickers
 * work as in the editor), and only copied to everyone on "Speichern".
 */
export function BulkEditDialog({ ids, open, onOpenChange }: { ids: string[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  // once something is entered, only Abbrechen or × close it (Escape and a click beside it would lose it)
  const dirtyRef = useRef(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(o, d) => {
        if (!o && dirtyRef.current && (d.reason === 'escape-key' || d.reason === 'outside-press')) return
        onOpenChange(o)
      }}
    >
      {open && <BulkEditContent ids={ids} dirtyRef={dirtyRef} onClose={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function BulkEditContent({ ids, dirtyRef, onClose }: { ids: string[]; dirtyRef: RefObject<boolean>; onClose: () => void }) {
  const app = useApp()
  const { doc, user } = app
  const [draft, templateId] = useMemo(() => {
    const d = new Y.Doc()
    Y.applyUpdate(d, Y.encodeStateAsUpdate(doc))
    return [d, createThing(d, user, KIND.person, [{ key: 'givenName', value: tr('common.all') }])] as const
    // a fresh copy each time the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useDocVersion(draft)
  const draftCtx = useMemo(() => ({ ...app, doc: draft, select: () => {}, clickThing: () => {} }), [app, draft])
  const template = getThing(draft, templateId)
  const changes =
    BULK_KEYS.reduce((n, key) => n + propsOf(template, key).filter(([, p]) => !isEmpty(contentOf(p))).length, 0) +
    linksOf(draft, templateId).filter((l) => kindOf(getThing(draft, l.from === templateId ? l.to : l.from)) === KIND.org).length
  dirtyRef.current = changes > 0
  const names = ids.map((id) => {
    const t = getThing(doc, id)
    return (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)
  })

  return (
    <DialogContent full className="flex flex-col gap-0 overflow-hidden bg-muted p-0 [--full-b:var(--bar-room)] [--full-t:var(--safe-t)] sm:max-w-md">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 pb-2">
        <p className="mx-3 mb-3 mr-11 flex items-start gap-2 rounded-xl bg-blue-500/10 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
          <Info className="mt-px size-3.5 shrink-0" />
          {tr('bulkEdit.saved-later')}
        </p>
        <div className="flex flex-col items-center gap-1 px-4 pt-1 pb-4 text-center">
          <AvatarCluster ids={ids} />
          <DialogTitle className="mt-2 text-2xl font-semibold tracking-tight">{tr('common.n-persons', { n: ids.length })}</DialogTitle>
          <DialogDescription className="line-clamp-2 text-sm text-muted-foreground" title={names.join(', ')}>
            {names.join(', ')}
          </DialogDescription>
        </div>
        <Ctx.Provider value={draftCtx}>
          <DraftEditor templateId={templateId} count={ids.length} />
        </Ctx.Provider>
        <p className="px-6 text-center text-xs text-muted-foreground">{tr('bulkEdit.only-adds')}</p>
      </div>
      <div className="flex justify-end gap-2 border-t bg-background/60 p-3">
        <Button variant="secondary" onClick={onClose}>
          {tr('common.cancel')}
        </Button>
        <Button
          disabled={!changes}
          onClick={() => {
            applyDraft(doc, user, draft, templateId, ids)
            onClose()
          }}
        >
          {tr('bulkEdit.save-for-all', { n: ids.length })}
        </Button>
      </div>
    </DialogContent>
  )
}
