import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { create } from 'zustand'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import type { Media } from '@/model/media'
import { partsOf } from '@/model/mediaText'
import type { Noise } from '@/model/soundKinds'
import { TIMED, timesIn, wordAt, wordTimes } from '@/model/spoken'
import { voicesIn } from '@/model/voiceNames'
import { noisesOf, type Voice } from '@/model/voices'

/** Which video is played and where it is, for what stands next to it. */
export const usePlayed = create<{ id: string; at: number }>(() => ({ id: '', at: 0 }))

/** Who speaks in a recording or video, and what else is to be heard. */
export function useVoices(m: Media): { voices: Voice[]; sounds: Noise[] } {
  const { doc } = useApp(), names = useDocVersion(doc, { throttleMs: 1000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ voices: voicesIn(doc, m), sounds: noisesOf(m) }), [doc, m, names])
}
export const soundName = (n: Noise) => tr(`sounds.${n.kind}`)

/** so long the last word stays marked when nobody goes on */
const PAUSE = 2
/** The words that are said right now, marked without touching the text (`::highlight(spoken)` in index.css). */
const marks = 'highlights' in (globalThis.CSS ?? {}) ? new Highlight() : undefined
if (marks) CSS.highlights.set('spoken', marks)

/** The words of an entry as they are shown, each as the place it stands at. */
function wordsShown(el: Element): { word: string; range: Range }[] {
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes: { node: Text; at: number }[] = []
  let all = ''
  while (texts.nextNode()) {
    nodes.push({ node: texts.currentNode as Text, at: all.length })
    all += texts.currentNode.nodeValue
  }
  const place = (at: number, end: boolean) => nodes.findLast((n) => (end ? n.at < at : n.at <= at))!
  return [...all.matchAll(/\S+/g)].map((m) => {
    const range = document.createRange(), from = place(m.index, false), to = place(m.index + m[0].length, true)
    range.setStart(from.node, m.index - from.at)
    range.setEnd(to.node, m.index + m[0].length - to.at)
    return { word: m[0], range }
  })
}
/** Marks the word of a transcript that is said right now, if a model said when that is, and keeps what is said in sight. `here`: the entry it is in. */
export function useSpoken(list: RefObject<HTMLElement | null>, id: string, entries: { start?: number; text: string }[], here: number, now: number) {
  const read = partsOf(id), kept = read?.by === TIMED ? read.parts : undefined, timed = useMemo(() => timesIn(kept ?? []), [kept])
  const words = useRef<{ times: number[]; ranges: Range[] }>({ times: [], ranges: [] }), marked = useRef<Range | undefined>(undefined), before = useRef(-1)
  const mark = (r?: Range) => {
    if (r === marked.current) return
    if (marked.current) marks?.delete(marked.current)
    if ((marked.current = r)) marks?.add(r)
  }
  useEffect(() => {
    const el = list.current?.children[here], start = entries[here]?.start, until = entries.slice(here + 1).find((e) => e.start !== undefined)?.start ?? Infinity
    words.current = { times: [], ranges: [] }
    if (!marks || !el || start === undefined || !timed.length) return
    const shown = wordsShown(el.querySelector('[data-said]') ?? el)
    // the time that is written there is cut to a whole second
    words.current = { times: wordTimes(shown.map((w) => w.word), timed.filter((w) => w.start >= start - 0.01 && w.start < until + 1)), ranges: shown.map((w) => w.range) }
    return () => mark()
  }, [list, entries, here, timed])
  useEffect(() => {
    const n = wordAt(words.current.times, now)
    mark(now - words.current.times[n] < PAUSE ? words.current.ranges[n] : undefined)
  })
  // goes along while it plays, but not when somebody looks at another place
  useEffect(() => {
    const el = list.current?.children[here], last = list.current?.children[before.current]
    before.current = here
    if (!el || !last || el === last) return
    const { top, bottom } = last.getBoundingClientRect(), next = el.getBoundingClientRect()
    if (bottom > 0 && top < innerHeight && (next.bottom > innerHeight - 40 || next.top < 60)) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [list, here])
}
