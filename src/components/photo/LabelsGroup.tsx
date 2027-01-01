import { tr } from '@/i18n'
import { ListFilter, Plus, X } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel } from '@/components/ui/menu'
import { useApp } from '@/context'
import { addToken, type Token } from '@/model/filter'
import { isDocument, isNote, type Media } from '@/model/media'
import { ALGORITHM, labelPatch, labelsOn, mediaUse, unlabelPatch, type LabelOn } from '@/model/mediaLabels'
import { patchMedia } from '@/model/mediaStore'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { Mark } from '../Mark'
import { CategoryPicker } from '../PlaceParts'
import { MenuHelp } from '../Help'

const chip = 'flex h-7 max-w-full items-center gap-1.5 rounded-full bg-foreground/[0.07] px-2.5 text-sm transition hover:bg-foreground/[0.12]'
const percent = (share: number) => `${Math.max(1, Math.round(share * 100))} %`

/** The labels of a photo or file and the colours it is made of. A tap on a label says who gave it, and shows all that have it. */
export function LabelsGroup({ m }: { m: Media }) {
  const { doc, user, filter } = useApp()
  const on = labelsOn(doc, m), colors = m.props.colors ?? []
  const all = (t: Token) => useUi.getState().go({ ...(isDocument(m) ? { view: isNote(m) ? ('notes' as const) : ('files' as const) } : { view: 'photos' as const, photoPage: 'all' as const }), filter: addToken(filter, t) })
  const by = (l: LabelOn) => (!l.by ? tr('labels.by-hand') : l.by === ALGORITHM ? tr('labels.by-algorithm') : l.by)
  return (
    <Group title={tr('common.labels')} help="labels">
      <div className="flex flex-wrap gap-1.5 px-3 py-2.5">
        {on.map((l) => (
          <DropdownMenu key={l.id}>
            <DropdownMenuTrigger className={chip}>
              <Mark mark={l.mark} className="leading-none" />
              <span className="truncate">{l.label}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              <MenuGroup>
                <MenuLabel>{by(l)}</MenuLabel>
                <MenuItem onClick={() => all({ k: 'orgCategory', id: l.id })}>
                  <ListFilter /> {tr('labels.show-all')}
                </MenuItem>
                <MenuItem variant="destructive" onClick={() => patchMedia(m.id, unlabelPatch(m, user, l.id))}>
                  <X /> {tr('common.remove')}
                </MenuItem>
              </MenuGroup>
              <MenuHelp id="labels" />
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
        <CategoryPicker use={mediaUse(m)} exclude={on.map((l) => l.id)} onPick={(id) => patchMedia(m.id, labelPatch(m, user, id))} className="flex h-7 items-center gap-1 rounded-full px-2 text-sm text-primary hover:bg-foreground/[0.07]">
          <Plus className="size-4" /> {tr('common.category-add')}
        </CategoryPicker>
      </div>
      {colors.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2.5">
          {colors.map((c) => (
            <button key={c.hex} className="flex items-center gap-2 rounded-lg text-left text-xs" title={tr('labels.show-colour', { hex: c.hex })} onClick={() => all({ k: 'color', id: c.hex })}>
              <span className="size-7 rounded-full ring-1 ring-foreground/15 ring-inset" style={{ background: c.hex }} />
              <span>
                <span className="block font-medium uppercase tabular-nums">{c.hex}</span>
                <span className="block text-muted-foreground tabular-nums">{percent(c.share)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Group>
  )
}
