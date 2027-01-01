import { tr } from '@/i18n'
import { Pencil, Trash } from '@/components/icons'
import { MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import type { Fact } from '@/model/facts'
import { softDeleteThing } from '@/model/ops'
import { openFact } from './open'

/** What can be done with a fact, in the menu of everything that can be chosen (PersonActions.tsx): it is written in as the document it is. */
export function FactItems({ fact }: { fact: Fact }) {
  const { doc, user } = useApp()
  return (
    <MenuItem onClick={() => openFact(doc, user, fact, true)}>
      <Pencil /> {tr('common.edit')}
    </MenuItem>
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
