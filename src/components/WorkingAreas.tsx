import { MenuCheckboxItem, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp } from '@/context'
import { chooseWorking, useWorking, working } from '@/hooks/useAreas'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { areasToPick } from '@/model/areas/content'
import { mayWrite } from '@/model/areas/rights'
import { atLeast } from '@/model/areas/scope'
import { fileAreas } from '@/model/mediaStore'
import { AreaLine, readNote } from './AreaLine'
import { AreaSign } from './AreaSign'
import { MenuHelp } from './Help'

/*
 * "Neues kommt in": the areas whoever looks is working in. What is made new and belongs to nobody yet goes to
 * each of them. One is always chosen.
 */

/** The areas somebody can work in, and those chosen now. */
export function useWorkingAreas() {
  const { doc } = useApp()
  useDocVersion(doc)
  useWorking()
  const mine = areasToPick(doc, fileAreas()), all = mine.filter((a) => mayWrite(doc, a.id) && atLeast(a.right, 'write')), now = working(doc)
  return { all, now, chosen: all.filter((a) => now.includes(a.id)), /** those that are only read: listed, never chosen */ rest: mine.filter((a) => !all.includes(a)) }
}

/** One line to tick for each area, for any menu. */
export function WorkingChoices() {
  const { doc } = useApp(), { all, now, rest } = useWorkingAreas()
  return [...all, ...rest].map((a) => {
    const on = now.includes(a.id), may = all.includes(a)
    return (
      <MenuCheckboxItem key={a.id} checked={on} disabled={!may || (on && now.length < 2)} closeOnClick={false} onCheckedChange={(next) => chooseWorking(doc, next ? [...now, a.id] : now.filter((x) => x !== a.id))}>
        <AreaLine area={a} note={may ? undefined : readNote(a)} />
      </MenuCheckboxItem>
    )
  })
}

/** The same as a line of a menu that opens them. Nothing for somebody who can work in one area only. */
export function WorkingAreasMenu() {
  const { all, chosen } = useWorkingAreas()
  if (all.length < 2) return null
  return (
    <MenuSub>
      <MenuSubTrigger>
        <AreaSign colors={chosen.map((a) => a.color)} size="md" /> {tr('areas.work-in')}
      </MenuSubTrigger>
      <MenuSubContent className="w-60">
        <WorkingChoices />
        <MenuHelp id="area-entries" />
      </MenuSubContent>
    </MenuSub>
  )
}
