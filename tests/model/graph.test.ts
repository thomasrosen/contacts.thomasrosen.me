import { expect, test } from 'vitest'
import { graphData } from '@/components/graphData'
import { computeLayout } from '@/components/graphLayout'
import type { LayoutRequest, LayoutResult } from '@/components/graphTypes'
import { EMPTY_FILTER } from '@/model/filter'
import { bigBook } from './big'
import { ME, newBook, person } from './book'

/* How the graph arranges people (src/components/graphLayout.ts), with an address book of a real size. */

type Laid = LayoutResult & { pairs: LayoutRequest['pairs'] }
async function book() {
  const doc = await newBook()
  person(doc, 'Anna Becker', ME)
  bigBook(doc, ME)
  /** As the view does it: from the last picture, with or without organisations. */
  return (showOrgs: boolean, last?: LayoutResult): Laid => {
    const d = graphData(doc, { ...EMPTY_FILTER, showOrgs }, { cats: {} })
    const pairs = [...d.pairs].map(([key, p]) => ({ key, a: p.a, b: p.b, weight: d.weightOf(p) }))
    const info = d.nodeIds.map((id) => ({ core: id === ME, org: false, label: d.label.name(id), degree: d.degree.get(id) ?? 0, nameW: d.label.name(id).length * 6.6, hintW: 0 }))
    return { ...computeLayout({ ids: d.nodeIds, info, pairs, anchors: d.anchors, previous: last?.nodes.map((n) => [n.id, n.x!, n.y!]) ?? [], previousIslands: last?.islands, first: !last }), pairs }
  }
}
const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]
const wide = ({ nodes }: LayoutResult) => Math.max(...(['x', 'y'] as const).map((k) => Math.max(...nodes.map((n) => n[k]!)) - Math.min(...nodes.map((n) => n[k]!))))

test('who is connected stands close together', async () => {
  const { nodes, pairs } = (await book())(false), at = new Map(nodes.map((n) => [n.id, n]))
  const far = (a: string, b: string) => Math.hypot(at.get(a)!.x! - at.get(b)!.x!, at.get(a)!.y! - at.get(b)!.y!)
  const linked = middle(pairs.filter((p) => p.a !== ME && p.b !== ME).map((p) => far(p.a, p.b))), any = middle(nodes.map((n, i) => far(n.id, nodes[(i * 97 + 31) % nodes.length].id)))
  expect(linked).toBeLessThan(any / 4)
}, 30_000)

test('switching something off and on again does not push everybody further and further apart', async () => {
  const lay = await book(), first = lay(false)
  let last: LayoutResult = first
  for (let i = 0; i < 3; i++) last = lay(false, lay(true, last))
  expect(wide(last)).toBeLessThan(wide(first) * 2.5)
  // a picture that was pushed apart before comes together again, and then stays as it is
  const healed = lay(false, { ...last, nodes: last.nodes.map((n) => ({ ...n, x: n.x! * 8, y: n.y! * 8 })) })
  expect(wide(healed)).toBeLessThan(wide(first) * 2.5)
  expect(Math.abs(wide(lay(false, healed)) - wide(healed))).toBeLessThan(wide(healed) / 10)
}, 30_000)
