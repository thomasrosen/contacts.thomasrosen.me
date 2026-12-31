import { useMemo } from 'react'
import { create } from 'zustand'
import { guideOf } from '@/model/documents'
import { findInGuide, placeOf, topOf, type Block, type Detail, type Guide, type GuideFind, type Part, type Step } from '@/model/guide'
import { hasPicture, type Media } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { useUi } from '@/state/ui'
import { useAsMarkdown } from './writing'

/*
 * A recipe or instructions as cards, one after the other: the cover, what is needed, each step. On a computer
 * they stand below each other, a phone shows one at a time (GuideView.tsx). The top of the page and the
 * timers know from here which one that is.
 */

export type Card = { /** where it is, as `data-place` */ place: string } & (
  | { kind: 'cover'; about?: string; portions?: string; /** the picture behind it */ picture?: Media }
  | { kind: 'info'; details: Detail[]; blocks: Block[] }
  /** a chapter and its smaller ones; `at`: the number of the first */
  | { kind: 'needs'; at: number; parts: Part[] }
  | { kind: 'words'; title?: string; blocks: Block[] }
  | { kind: 'step'; step: Step; /** the chapter that begins with it */ begins?: string; /** the one it is in, if there are several with steps */ chapter?: string }
  | { kind: 'source' }
)

/** More than this does not fit on the cover: it is there in short, and whole on a card of its own. */
const LONG = 180

export function cardsOf(g: Guide): Card[] {
  const { about, portions, details, rest } = topOf(g), top = g.cover ? mediaOf(g.cover) : undefined, picture = top && hasPicture(top) && !top.deletedAt ? top : undefined
  // what can't be behind the words still has to be somewhere
  const blocks: Block[] = [...(about && about.length > LONG ? [{ t: 'text' as const, text: about }] : []), ...(g.cover && !picture ? [{ t: 'media' as const, ids: [g.cover] }] : []), ...rest]
  const out: Card[] = [{ place: 'top', kind: 'cover', about, portions, picture }]
  if (details.length || blocks.length) out.push({ place: 'info', kind: 'info', details, blocks })
  g.needs.forEach((p, i) => {
    const before = out.at(-1)
    if (before?.kind === 'needs' && p.level > 2) before.parts.push(p)
    else out.push({ place: placeOf.needs(i), kind: 'needs', at: i, parts: [p] })
  })
  const several = g.parts.filter((p) => p.steps.length).length > 1
  g.parts.forEach((p, i) => {
    // a chapter with nothing in it but smaller ones is only their name
    if (p.before.length || !p.steps.length) out.push({ place: placeOf.part(i), kind: 'words', title: p.title, blocks: p.before })
    p.steps.forEach((step, j) => out.push({ place: placeOf.step(step), kind: 'step', step, ...(p.title && !j && !p.before.length ? { begins: p.title } : {}), ...(p.title && several ? { chapter: p.title } : {}) }))
  })
  if (g.source) out.push({ place: 'source', kind: 'source' })
  return out
}

/** Phone: the recipe that is read one card at a time, which one is there, and what they all are. */
export const useGuideCard = create<{ media: string; at: number; cards: Card[] }>(() => ({ media: '', at: 0, cards: [] }))

/** Shows the card with this place, in the recipe that is open. */
export const goInGuide = (media: string, place: string) => useUi.getState().set({ docSpot: { media, place } })

/** The recipe or instructions that are read right now, large. */
export function readNow(): { m: Media; guide: Guide } | undefined {
  const id = useUi.getState().openPhoto, m = id && useAsMarkdown.getState().id !== id ? mediaOf(id) : undefined, guide = m && guideOf(m)
  return guide ? { m, guide } : undefined
}
/** What the search finds in it. */
export function useInGuide(text: string): { m: Media; guide: Guide; finds: GuideFind[] } | undefined {
  const open = useUi((u) => u.openPhoto), markdown = useAsMarkdown((e) => e.id), texts = useMediaTexts()
  return useMemo(() => {
    const now = text.trim() ? readNow() : undefined
    return now && { ...now, finds: findInGuide(now.guide, text) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, open, markdown, texts])
}
