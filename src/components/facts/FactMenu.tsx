import { tr } from '@/i18n'
import { FileText, Pencil, Trash } from '@/components/icons'
import { MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import type { Fact } from '@/model/facts'
import { softDeleteThing } from '@/model/ops'
import { editFact, useFactEdit } from './FactEdit'
import { FactSheet } from './FactSheet'
import { openFact } from './open'

/** Its sentence can be seen right now, so it can be changed where it stands. */
const inSight = (id: string) =>
  [...document.querySelectorAll(`[data-fact="${CSS.escape(id)}"]`)].some((el) => {
    const { top, bottom, height } = el.getBoundingClientRect()
    return height > 0 && bottom > 0 && top < innerHeight && el.checkVisibility()
  })

/** What can be done with a fact, in the menu of everything that can be chosen (PersonActions.tsx). */
export function FactItems({ fact }: { fact: Fact }) {
  const { doc, user } = useApp()
  return (
    <>
      <MenuItem onClick={() => editFact(fact.id, true, !inSight(fact.id))}>
        <Pencil /> {tr('common.edit')}
      </MenuItem>
      <MenuItem onClick={() => openFact(doc, user, fact)}>
        <FileText /> {tr('factParts.as-document')}
      </MenuItem>
    </>
  )
}

export function FactDelete({ id }: { id: string }) {
  const { doc, user } = useApp()
  return (
    <>
      <MenuSeparator />
      <MenuItem variant="destructive" onClick={() => softDeleteThing(doc, user, id)}>
        <Trash /> {tr('common.delete')}
      </MenuItem>
    </>
  )
}

/** A fact that is changed from where only a picture of it stands (tiles, graph): in a small window. */
export function FactWindow() {
  const { id, apart } = useFactEdit()
  return id && apart ? <FactSheet title={tr('common.fact')} ids={[id]} onClose={() => editFact('')} /> : null
}
