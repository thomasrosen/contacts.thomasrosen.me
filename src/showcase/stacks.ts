import { labelId } from '@/model/mediaLabels'
import type { PilesOf } from '@/model/mediaFar'
import { pilesOf, scopeKey, type Pile, type Scope } from '@/model/piles'

/* The stacks of the examples: the app works them out on its server, which is only played here (sandbox.ts). */

const DAY = 86_400_000
const photo = (...n: number[]) => n.map((x) => `photo-${x}`)
const pile = (id: string, [from, to]: [number, number], items: Pile['items'], about?: Pile['about'], cover = items.flatMap((x) => (typeof x === 'string' ? x : x.cover)).slice(0, 3)): Pile => ({ id, from: Date.now() - from * DAY, to: Date.now() - to * DAY, cover, items, ...(about && { about }) })

export function stacksFor(asked: PilesOf): Pile['items'] {
  const { files = false, all, by = 'date', events, things = [] } = asked
  // what is no file is worked out as the app does it: the files of the examples are played, too
  if (all) return [...pilesOf({ photos: things.filter((t) => t.type !== 'recipe'), events, files, all, by, series: [], guides: [], better: () => 0 }), ...playedFor({ files, all, by })]
  return playedFor({ files, by })
}
function playedFor(scope: Scope): Pile['items'] {
  const { files, by } = scope, at = scopeKey(scope)
  const trip = pile(`${at}trip:photo-10`, [40, 34], [...photo(5, 6), pile(`${at}day:photo-10`, [40, 40], photo(7, 8, 9, 10), [['on:sternwarte', 80], ['on:jonas', 60]])], [['on:sofia', 90], ['on:mira', 80], ['on:sternwarte', 60]])
  const talk = pile(`${at}match:doc-audio`, [12, 12], ['doc-audio', 'doc-transcript', 'doc-code'], [['on:karl', 100], ['on:sternwarte', 60]])
  if (by === 'type')
    return [
      pile(`${at}type:image`, [61, 1], [...photo(2, 3, 1, 4), trip, ...photo(11, 12)]),
      ...(files ? [pile(`${at}type:text`, [20, 1], ['doc-text', 'doc-recipe', 'doc-transcript', 'doc-code']), 'doc-pdf', 'doc-table', 'doc-audio'] : []),
    ]
  if (by === 'labels')
    return [
      pile(`${at}label:${labelId('night')}`, [61, 1], photo(1, 3, 5, 7, 9, 11)),
      pile(`${at}label:${labelId('city')}`, [61, 1], photo(2, 4, 6, 8, 10, 12)),
      ...(files ? ['doc-recipe', 'doc-pdf', 'doc-text', 'doc-table', talk] : []),
    ]
  if (by === 'match') return [pile(`${at}match:photo-3`, [4, 1], photo(1, 3, 4), [['on:mira', 100], ['on:sternwarte', 70]]), 'photo-2', ...(files ? ['doc-recipe', 'doc-pdf', 'doc-text', 'doc-table', talk] : []), { ...trip, id: `${at}match:photo-10` }]
  return [...photo(2, 3, 1, 4), ...(files ? ['doc-recipe', 'doc-pdf', 'doc-text', 'doc-table', talk] : []), trip]
}
