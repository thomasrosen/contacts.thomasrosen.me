import type * as Y from 'yjs'
import { useApp } from '@/context'
import { factDate } from '@/model/factDates'
import { factPlace } from '@/model/factPlaces'
import { mediaIn, type Fact } from '@/model/facts'
import { factDocument } from '@/model/notes'
import { getThing, kindOf } from '@/model/ops'
import { parseDateParts, toIsoDate } from '@/model/period'
import { selectionOf } from '@/state/ui'
import { goCalendar } from '../calendarPlace'
import { useToWrite } from '../doc/writing'
import { showPhoto } from '../photo/open'

/** Opens the fact itself, which is a document like every other text; `write`: to write in it at once. */
export const openFact = (doc: Y.Doc, user: string, fact: Fact, write = false) =>
  void factDocument(doc, user, fact).then((id) => {
    useToWrite.setState({ id: write ? id : '' })
    showPhoto(id, { list: [id] })
  })

/** Opens what words are connected with; a date: whoever's it is, a plain one in the calendar. */
export function useOpenLinked() {
  const { doc, select } = useApp()
  return (id: string) => {
    if (mediaIn(id)) return showPhoto(mediaIn(id))
    const place = factPlace(doc, id)
    if (place) return select({ kind: 'adr', facet: place.facet, parts: place.parts })
    const d = factDate(doc, id)
    if (!d) return select(selectionOf(kindOf(getThing(doc, id)), id))
    const [a, b] = d.who
    if (b) select({ kind: 'pair', a, b })
    else if (a) select(selectionOf(kindOf(getThing(doc, a)), a))
    else goDay(d.start)
  }
}
export const goDay = (date: string) => {
  const { y, m, d } = parseDateParts(date)
  goCalendar({ day: toIsoDate({ y: y ?? new Date().getFullYear(), m: m ?? 1, d: d ?? 1 }) })
}
