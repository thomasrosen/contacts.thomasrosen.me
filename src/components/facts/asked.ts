import { useMemo } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import type { Part } from '@/model/everything'
import { askFacts, isOpen, isQuestion, narrowFacts } from '@/model/facts'
import { useUi } from '@/state/ui'
import type { Entry } from '../everything'
import { useFactEdit } from './FactEdit'

/**
 * What the view of facts makes of everything there is (`parts`): a question like "Wer mag Käse?" is answered, and it
 * can show only those that are connected with something, or only those that are not. `n`: how many facts there are
 * before that, `open`: so many of them not connected, `people`: whom the question was about.
 */
export function useFactsAsked(on: boolean, parts: Map<Part, Entry[]>) {
  const { doc, user, filter } = useApp(), version = useDocVersion(doc, { throttleMs: 300 })
  const show = useUi((u) => u.factShow), edited = useFactEdit((s) => s.id)
  return useMemo(() => {
    const answer = on && isQuestion(filter.query) ? askFacts(doc, filter.query, user) : null
    const all: Entry[] = answer ? narrowFacts(doc, answer.facts, filter.tokens).map((fact) => ({ part: 'fact', id: fact.id, fact })) : (parts.get('fact') ?? [])
    const open = new Set(on ? all.flatMap((x) => (x.part === 'fact' && isOpen(x.fact) ? [x.id] : [])) : [])
    // the one that is being connected does not leave while one is at it
    const found = on && (answer || show !== 'all') ? new Map(parts).set('fact', show === 'all' ? all : all.filter((x) => x.id === edited || open.has(x.id) === (show === 'open'))) : parts
    return { found, n: all.length, open: open.size, people: answer?.people ?? [] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, parts, doc, user, filter.query, filter.tokens, show, edited, version])
}
