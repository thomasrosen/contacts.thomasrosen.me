import { tr } from '@/i18n'
import { useEffect, useState } from 'react'
import { fmtBytes } from '@/lib/bytes'
import { factModel } from '@/model/aiLocal'
import { ModelOffer } from '../ModelOffer'

/** Where facts are written down: the model that reads them on this device instead of in the cloud, until it is there or not wanted. */
export function FactsOffer() {
  const { state, part, error, refused } = factModel.use()
  const [possible, setPossible] = useState(false)
  useEffect(() => void factModel.possible().then(setPossible), [])
  if (!possible || state === 'ready' || (state === 'off' && refused && !error)) return null
  const loading = state === 'loading'
  return <ModelOffer title={tr('factsOffer.title')} about={error ? tr('common.load-failed') : loading ? tr('factsOffer.loading', { Math: Math.floor(part * 100) }) : tr('factsOffer.about', { bytes: fmtBytes(factModel.bytes) })} part={loading ? part : undefined} onLoad={factModel.download} onClose={() => (loading ? void factModel.remove() : factModel.refuse())} />
}
