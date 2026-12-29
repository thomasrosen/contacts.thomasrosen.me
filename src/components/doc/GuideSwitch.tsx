import { useApp } from '@/context'
import { tr } from '@/i18n'
import type { GuideKind } from '@/model/guide'
import type { Media } from '@/model/media'
import { isSure } from '@/model/textFind'
import { foundOf, linkFound } from '@/model/textLinks'
import { Segmented } from '../calendar/segmented'
import { guideName } from './DocThumb'
import { useAsMarkdown } from './writing'

/** Above a recipe or instructions: to read it as one, or as the Markdown it is, to write in like in any text. */
export function GuideSwitch({ m, kind }: { m: Media; kind: GuideKind }) {
  const { doc } = useApp(), markdown = useAsMarkdown((e) => e.id === m.id)
  const show = (v: 'guide' | 'markdown') => {
    useAsMarkdown.setState({ id: v === 'markdown' ? m.id : '' })
    // what was written and is known by now is linked in the text too, so that the thing knows of the recipe
    const found = v === 'guide' ? foundOf(doc, m).filter((f) => f.kind === 'thing' && isSure(f)) : []
    if (found.length) void linkFound(m, found)
  }
  return (
    <div className="mb-4 flex justify-center">
      <Segmented fit className="bg-foreground/6" label={tr('guide.view')} value={markdown ? 'markdown' : 'guide'} onChange={show} options={[{ value: 'guide', label: guideName(kind) }, { value: 'markdown', label: tr('guide.markdown') }]} />
    </div>
  )
}
