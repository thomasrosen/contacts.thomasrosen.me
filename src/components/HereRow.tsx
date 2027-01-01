import { tr } from '@/i18n'
import { Loader, LocateFixed } from '@/components/icons'
import { ListRow, RowText } from './ListRow'

/** Above a list that is to be sorted by distance: where one is oneself is still looked for, or may not be known. A tap asks again. */
export const HereRow = ({ denied, onRetry }: { denied?: boolean; onRetry: () => void }) => (
  <ListRow className="h-[54px] rounded-lg px-2" onClick={onRetry}>
    <span className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">{denied ? <LocateFixed className="size-5" /> : <Loader className="size-5 animate-spin" />}</span>
    <RowText title={denied ? tr('common.location-denied') : tr('here.looking')} sub={denied ? tr('here.allow') : tr('here.by-name')} />
  </ListRow>
)
