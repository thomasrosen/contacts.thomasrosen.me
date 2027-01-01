import { tr } from '@/i18n'
import type { Draft } from '@/model/facts'
import { useUi, type FactShow } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { FactInput } from './FactInput'
import { FactsOffer } from './FactsOffer'
import { Chip } from './parts'

/** What stands at the top of the view of facts, in its list: writing one down, who a question was about, and which are still to be connected, where some are. The field only adds; searching and asking is what the search is for. */
export function FactStart({ n, open, people, onAdd }: { /** how many facts there are */ n: number; /** so many of them are not connected */ open: number; /** the answer to "Wer …?" */ people: string[]; onAdd: (draft: Draft) => void }) {
  const show = useUi((u) => u.factShow)
  const tabs: { value: FactShow; label: string }[] = [
    { value: 'all', label: tr('common.all-n', { n }) },
    { value: 'linked', label: tr('factPages.linked-n', { x: n - open }) },
    { value: 'open', label: tr('factPages.open-n', { n: open }) },
  ]
  return (
    <div className="-mx-3 max-w-2xl pb-1">
      <FactInput placeholder={tr('factPages.new-hint')} onSubmit={onAdd} />
      <FactsOffer />
      {people.length > 0 && <div className="mx-3 mb-3 flex flex-wrap gap-1.5">{people.map((id) => <Chip key={id} id={id} />)}</div>}
      {(open > 0 || show !== 'all') && (
        <div className="mx-3 mb-3">
          <Segmented label={tr('factPages.which')} value={show} options={tabs} onChange={(factShow) => useUi.getState().set({ factShow })} className="bg-foreground/[0.06]" />
        </div>
      )}
    </div>
  )
}
