import { tr } from '@/i18n'
import { useApp } from '@/context'
import { commentsOn, type Comment } from '@/model/comments'
import type { CommentSpot } from '@/model/media'
import { useMediaVersion } from '@/model/mediaStore'
import { useMediaTexts } from '@/model/mediaText'
import { stampText } from '@/model/writtenText'

/** All notes on something, always as they are now. */
export function useComments(on: string, prop?: string): Comment[] {
  const { doc } = useApp()
  useMediaVersion()
  useMediaTexts()
  return commentsOn(on, prop, doc)
}

/** Where in it: "1:12", "Seite 3". */
export function spotText(at: CommentSpot) {
  if (at.start !== undefined) return stampText(at.start)
  if (at.page !== undefined) return tr('comments.page', { page: at.page })
  return ''
}

/** Pins that would lie on each other stand together as one. */
export const together = (list: Comment[], near: (a: CommentSpot, b: CommentSpot) => boolean) => grouped(list, (a, b) => near(a.at, b.at))
export function grouped<T>(list: T[], near: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = []
  for (const c of list) {
    const same = out.find((g) => near(g[0], c))
    if (same) same.push(c)
    else out.push([c])
  }
  return out
}
