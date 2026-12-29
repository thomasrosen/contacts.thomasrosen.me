import { locale, tr } from '@/i18n'
import { Loader, X } from '@/components/icons'
import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { askPlain, similar } from '@/model/ai'
import { factModel, similarModel } from '@/model/aiLocal'
import { embedText, factsTask, MAX_ANSWER, MAX_FACTS, MAX_PROMPT, MAX_TEXT, READ_TIMEOUT } from '@/model/aiTasks'
import { LocalRow } from './Ai'
import { Segmented } from './calendar/segmented'
import { Group } from './Grouped'
import { Notice } from './Notice'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/*
 * Settings, developer tools: ask each model something and see what comes back, and how much it can
 * take. Those in the cloud answer freely; those on this device only do the one thing they were made for.
 */

type Which = 'cloudflare' | 'claude' | 'apple' | 'facts' | 'similar'
/** `mark`: the part of the text to put one's own in place of */
type Template = { name: string; system?: string; text: string; mark: string }
type Model = { label: string; can: string; limits: [what: string, much: string][]; placeholder: string; templates: Template[] }
type Answer = { text: string; notes: string[] }

const n = (x: number) => x.toLocaleString(locale)
const percent = (x: number) => `${Math.round(x * 100)} %`
/** https://developers.cloudflare.com/workers-ai/platform/pricing/ for gemma-4-26b-a4b-it, per token */
const NEURONS_IN = 9091 / 1e6, NEURONS_OUT = 27273 / 1e6, FREE = 10_000

const SENTENCE = tr('aiPlayground.example-sentence')
/** The very same as for a new fact (toRead in factAi.ts), with an invented address book. */
const fact = (): Template => {
  const { system, prompt } = factsTask([{ id: '1', text: SENTENCE, writer: tr('aiPlayground.example-writer'), known: [{ id: 'lea', name: tr('aiPlayground.example-person-1') }, { id: 'jonas', name: tr('aiPlayground.example-person-2') }] }])
  return { name: tr('common.fact'), system, text: prompt, mark: SENTENCE }
}
const QUESTION = tr('aiPlayground.example-question')
const cloudTemplates = [fact(), { name: tr('aiPlayground.free-question'), system: tr('aiPlayground.example-system'), text: QUESTION, mark: QUESTION }]
const asked: Model['limits'] = [
  [tr('aiPlayground.answer'), tr('aiPlayground.max-tokens', { MAX_ANSWER: n(MAX_ANSWER) })],
  [tr('aiPlayground.input-here'), tr('aiPlayground.max-characters', { MAX_PROMPT: n(MAX_PROMPT) })],
  [tr('aiPlayground.waiting-time'), tr('aiPlayground.max-seconds', { x: READ_TIMEOUT / 1000 })],
  [tr('aiPlayground.facts-in-app'), tr('aiPlayground.facts-limit', { MAX_FACTS, MAX_TEXT: n(MAX_TEXT) })],
]

const MODELS: Record<Which, Model> = {
  cloudflare: {
    label: 'Cloudflare',
    can: tr('aiPlayground.gemma-can'),
    limits: [
      [tr('aiPlayground.input-and-answer'), tr('aiPlayground.gemma-context')],
      ...asked,
      [tr('aiPlayground.free-per-day'), tr('aiPlayground.free-neurons', { FREE: n(FREE) })],
    ],
    placeholder: tr('aiPlayground.ask-something'),
    templates: cloudTemplates,
  },
  claude: {
    label: 'Claude',
    can: tr('aiPlayground.claude-can'),
    limits: [[tr('aiPlayground.input-and-answer'), tr('aiPlayground.claude-context')], ...asked, [tr('aiPlayground.cost-per-million'), tr('aiPlayground.claude-cost')]],
    placeholder: tr('aiPlayground.ask-something'),
    templates: cloudTemplates,
  },
  apple: {
    label: 'Apple',
    can: tr('aiPlayground.apple-can'),
    limits: [
      [tr('aiPlayground.input-and-answer'), tr('aiPlayground.apple-context')],
      [tr('aiPlayground.waiting-time'), tr('aiPlayground.max-seconds', { x: READ_TIMEOUT / 1000 })],
      [tr('aiPlayground.amount'), tr('aiPlayground.unlimited')],
      [tr('aiPlayground.device'), tr('aiPlayground.apple-needs')],
    ],
    placeholder: tr('aiPlayground.ask-something'),
    templates: cloudTemplates,
  },
  facts: {
    label: tr('common.facts'),
    can: tr('aiPlayground.gliner-can'),
    limits: [
      [tr('aiPlayground.input'), tr('aiPlayground.gliner-limit')],
      [tr('aiPlayground.test-duration'), tr('aiPlayground.gliner-duration')],
      [tr('aiPlayground.amount'), tr('aiPlayground.unlimited')],
    ],
    placeholder: tr('aiPlayground.one-sentence'),
    templates: [{ name: tr('common.fact'), text: SENTENCE, mark: SENTENCE }],
  },
  similar: {
    label: tr('aiPlayground.similar'),
    can: tr('aiPlayground.embedding-can'),
    limits: [
      [tr('aiPlayground.input'), tr('aiPlayground.embedding-limit', { MAX_TEXT: n(MAX_TEXT) })],
      [tr('aiPlayground.amount'), tr('aiPlayground.unlimited')],
      [tr('aiPlayground.device'), tr('aiPlayground.needs-webgpu')],
    ],
    placeholder: tr('aiPlayground.embedding-placeholder'),
    templates: [{ name: tr('aiPlayground.search-facts'), text: tr('aiPlayground.embedding-example'), mark: tr('aiPlayground.embedding-question') }],
  },
}
const KINDS = { person: tr('common.person'), org: tr('common.org'), place: tr('common.place'), thing: tr('common.thing') }
const STANCES: Record<string, string> = { like: tr('aiPlayground.like'), dislike: tr('aiPlayground.dislike'), avoid: tr('aiPlayground.avoid'), wish: tr('aiPlayground.wish'), can: tr('aiPlayground.can'), has: tr('aiPlayground.has') }

async function ask(which: Which, system: string, text: string, signal: AbortSignal): Promise<Answer> {
  if (which === 'facts') {
    const [found] = await factModel.run([text])
    const spans = found.spans.toSorted((a, b) => a.from - b.from).map((s) => `${KINDS[s.kind]}: ${text.slice(s.from, s.to)} (${percent(s.sure)})`)
    return { text: [...spans, tr('aiPlayground.attitude', { x: STANCES[found.stance] ?? 'keine', sure: percent(found.sure) })].join('\n'), notes: [] }
  }
  if (which === 'similar') {
    const [query, ...texts] = text.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!texts.length) throw new Error(tr('aiPlayground.second-line-missing'))
    const [first, ...vectors] = await similarModel.run([embedText({ query }), ...texts.map((t) => embedText({ text: t }))])
    return { text: similar(first, vectors).map((s) => `${percent(s.score)}  ${texts[s.index]}`).join('\n'), notes: [] }
  }
  const a = await askPlain(which, system, text, signal)
  const known = a.tokensIn !== undefined && a.tokensOut !== undefined
  return {
    text: a.text || tr('common.empty-parens'),
    notes: [
      a.by,
      ...(known ? [tr('aiPlayground.tokens-used', { tokensIn: n(a.tokensIn!), tokensOut: n(a.tokensOut!) })] : []),
      ...(known && which === 'cloudflare' ? [tr('aiPlayground.neurons-used', { Math: n(Math.ceil(a.tokensIn! * NEURONS_IN + a.tokensOut! * NEURONS_OUT)), FREE: n(FREE) })] : []),
      ...(a.cut ? [tr('aiPlayground.cut-off')] : []),
    ],
  }
}

const Line = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 px-3 py-2 text-sm">
    <span className="shrink-0 text-muted-foreground">{name}</span>
    <span className="text-right">{children}</span>
  </div>
)

export function AiPlayground({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [which, setWhich] = useState<Which>('cloudflare')
  const [system, setSystem] = useState('')
  /** the clouds share one, those on this device need something else each */
  const [texts, setTexts] = useState({ cloud: '', facts: '', similar: '' })
  const [answer, setAnswer] = useState<Answer | { error: string } | null>(null)
  const [busy, setBusy] = useState<AbortController | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const facts = factModel.use((s) => s.state), likes = similarModel.use((s) => s.state)
  const model = MODELS[which], cloud = which === 'cloudflare' || which === 'claude' || which === 'apple'
  const there = cloud || (which === 'facts' ? facts : likes) === 'ready'
  const slot = which === 'facts' || which === 'similar' ? which : 'cloud', text = texts[slot]
  const setText = (t: string) => setTexts((all) => ({ ...all, [slot]: t }))
  const length = text.length + (cloud ? system.length : 0), tooLong = cloud && length > MAX_PROMPT

  const stop = () => {
    if (!busy) return
    busy.abort()
    if (!cloud) (which === 'facts' ? factModel : similarModel).cancel()
    setBusy(null)
  }
  const show = (o: boolean) => {
    if (!o) stop()
    onOpenChange(o)
  }

  const fill = (t: Template) => {
    setSystem(t.system ?? '')
    setText(t.text)
    const at = t.text.indexOf(t.mark)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(at, at + t.mark.length)
    })
  }
  const send = async () => {
    if (busy || !there || tooLong || !text.trim()) return
    const mine = new AbortController(), start = performance.now()
    setBusy(mine)
    setAnswer(null)
    let got: typeof answer
    try {
      const a = await ask(which, system, text, mine.signal)
      got = { ...a, notes: [...a.notes, tr('aiPlayground.seconds', { x: ((performance.now() - start) / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) })] }
    } catch (err) {
      got = { error: err instanceof TypeError ? tr('aiPlayground.no-connection') : String((err as Error)?.message ?? err) }
    }
    if (mine.signal.aborted) return
    setAnswer(got)
    setBusy(null)
  }

  return (
    <SheetDialog open={open} onOpenChange={show} label={tr('aiPlayground.title')} className="sm:max-w-xl">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title={tr('common.close')} onClick={() => show(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('aiPlayground.title')}
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-1 pb-6">
          <div className="mx-3 mb-4">
            <Segmented
              label={tr('aiPlayground.model')}
              value={which}
              options={(Object.keys(MODELS) as Which[]).map((value) => ({ value, label: MODELS[value].label }))}
              onChange={(w) => {
                stop()
                setAnswer(null)
                setWhich(w)
              }}
              className="bg-foreground/5"
            />
          </div>
          <Group>
            <p className="px-3 py-2.5 text-sm">{model.can}</p>
            {!cloud && (
              <div className="px-3">
                <LocalRow key={which} name={tr('aiPlayground.model-here')} note={tr('aiPlayground.load-once')} model={which === 'facts' ? factModel : similarModel} open={open} />
              </div>
            )}
          </Group>

          <Group
            title={tr('aiPlayground.input')}
            action={
              <span className="flex gap-1">
                {model.templates.map((t) => (
                  <Button key={t.name} size="xs" variant="outline" onClick={() => fill(t)}>
                    {t.name}
                  </Button>
                ))}
              </span>
            }
          >
            {cloud && (
              <label className="block p-3">
                <span className="mb-1 block text-xs text-muted-foreground">{tr('aiPlayground.instruction')}</span>
                <Textarea value={system} onChange={(e) => setSystem(e.target.value)} placeholder={tr('aiPlayground.instruction-hint')} className="max-h-32" />
              </label>
            )}
            <div className="p-3">
              <Textarea
                ref={field}
                aria-label={tr('common.text')}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void send()}
                placeholder={model.placeholder}
                className="max-h-64 min-h-24"
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className={tooLong ? 'text-xs text-destructive tabular-nums' : 'text-xs text-muted-foreground tabular-nums'}>{tr('aiPlayground.n-characters', { length: n(length) })}</span>
                {busy ? (
                  <Button variant="secondary" onClick={stop}>
                    <Loader className="animate-spin" /> {tr('common.cancel')}
                  </Button>
                ) : (
                  <Button disabled={!there || tooLong || !text.trim()} onClick={() => void send()}>
                    {tr('aiPlayground.send')}
                  </Button>
                )}
              </div>
            </div>
          </Group>

          {answer &&
            ('error' in answer ? (
              <Notice tone="danger" className="mx-3 mb-4 break-words">
                {answer.error}
              </Notice>
            ) : (
              <Group title={tr('aiPlayground.answer')}>
                <p className="p-3 text-sm break-words whitespace-pre-wrap select-text">{answer.text}</p>
                <p className="px-3 py-2 text-xs text-muted-foreground">{answer.notes.join(' · ')}</p>
              </Group>
            ))}

          <Group title={tr('aiPlayground.limits')}>
            {model.limits.map(([what, much]) => (
              <Line key={what} name={what}>
                {much}
              </Line>
            ))}
          </Group>
          {cloud && <p className="mx-6 text-xs text-muted-foreground">{tr('aiPlayground.token-about')}</p>}
        </div>
      </div>
    </SheetDialog>
  )
}
