import { isDocument, type Media } from '@/model/media'
import { openDocument } from '../doc/Documents'
import { showPhoto } from '../photo/open'

/** Opens the receipt a booking stands with. */
export const openProof = (m: Media) => (isDocument(m) ? openDocument(m) : showPhoto(m.id, { list: [m.id] }))
