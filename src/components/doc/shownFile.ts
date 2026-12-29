import { type EditorView, WidgetType } from '@codemirror/view'
import { tr } from '@/i18n'
import { docTitle } from '@/model/documents'
import { mediaPage } from '@/model/facts'
import { hasPicture, isVideo } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { mediaSrc } from '@/model/mediaPictures'
import type { MentionSign } from '@/model/writtenText'

/** A file a text shows (`!@{ID}`), while it is written: its picture, else its name; one letter for the cursor. */
class ShownFile extends WidgetType {
  id: string
  words: string
  constructor(id: string, words: string) {
    super()
    this.id = id
    this.words = words
  }
  eq(o: ShownFile) {
    return o.id === this.id && o.words === this.words
  }
  toDOM(view: EditorView) {
    const m = mediaOf(this.id)!, el = document.createElement('span')
    el.dataset.mention = mediaPage(this.id)
    el.className = 'my-1 inline-block max-w-full overflow-hidden rounded-xl bg-foreground/6 align-top [text-indent:0]'
    if (hasPicture(m)) {
      const img = document.createElement('img')
      img.alt = this.words || docTitle(m)
      img.draggable = false
      img.className = 'block h-40 max-w-full object-cover'
      // the lines below don't jump when it comes
      img.style.aspectRatio = String(m.w && m.h ? Math.max(0.6, m.w / m.h) : 4 / 3)
      void mediaSrc(m, 400).then((src) => src && ((img.src = src), view.requestMeasure()))
      el.append(img)
    }
    const words = [this.words, hasPicture(m) ? isVideo(m) && !this.words && tr('common.video') : !this.words && docTitle(m)].filter(Boolean).join('')
    if (words) {
      const line = document.createElement('span')
      line.className = 'block truncate px-3 py-1.5 text-sm text-muted-foreground'
      line.textContent = words
      el.append(line)
    }
    return el
  }
  ignoreEvent() {
    return false
  }
}
export function shownFile(m: MentionSign) {
  const file = m.ids.length === 1 && mediaOf(m.ids[0])
  return file && !file.deletedAt ? new ShownFile(file.id, m.words ?? '') : undefined
}
