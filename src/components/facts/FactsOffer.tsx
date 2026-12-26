import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { X } from '@/components/icons'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { fmtBytes } from '@/lib/bytes'
import { factModel } from '@/model/aiLocal'
import { Group } from '../Grouped'

/** Where facts are written down: the model that reads them on this device instead of in the cloud, until it is there or not wanted. */
export function FactsOffer() {
  const { state, part, error, refused } = factModel.use()
  const [possible, setPossible] = useState(false)
  useEffect(() => void factModel.possible().then(setPossible), [])
  if (!possible || state === 'ready' || (state === 'off' && refused && !error)) return null
  const loading = state === 'loading'
  return (
    <Group>
      <div className="flex items-center gap-2 py-2.5 pr-2 pl-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{tr('factsOffer.title')}</p>
          <p className="text-xs text-muted-foreground">{error ? tr('common.load-failed') : loading ? tr('factsOffer.loading', { Math: Math.floor(part * 100) }) : tr('factsOffer.about', { bytes: fmtBytes(factModel.bytes) })}</p>
          {loading && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground transition-[width]" style={{ width: `${part * 100}%` }} />
            </div>
          )}
        </div>
        {!loading && (
          <Button size="sm" className="rounded-full" onClick={factModel.download}>
            {tr('common.load')}
          </Button>
        )}
        <IconButton title={loading ? tr('common.cancel') : tr('common.do-not-load')} onClick={() => (loading ? void factModel.remove() : factModel.refuse())}>
          <X className="size-4" />
        </IconButton>
      </div>
    </Group>
  )
}
