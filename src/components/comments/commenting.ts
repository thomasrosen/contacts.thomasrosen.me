import { create } from 'zustand'
import type { CommentSpot } from '@/model/media'

/** The small window with comments: those of one spot, or a new one. There is only one, for the whole app. */
type Commenting = { ids: string[]; draft: CommentSpot | null; at: DOMRect | null; cancel?: () => void }
export const useCommenting = create<Commenting>(() => ({ ids: [], draft: null, at: null }))
export const showComments = (ids: string[], at: DOMRect) => useCommenting.setState({ ids, draft: null, at, cancel: undefined })
/** `cancel`: nothing was written after all. */
export const newComment = (draft: CommentSpot, at: DOMRect, cancel?: () => void) => useCommenting.setState({ ids: [], draft, at, cancel })
export const closeComments = () => useCommenting.setState({ at: null, cancel: undefined })
/** Those of a field, or the first one. */
export const fieldComments = (on: string, prop: string, ids: string[], at: DOMRect) => (ids.length ? showComments(ids, at) : newComment({ on, prop }, at))
