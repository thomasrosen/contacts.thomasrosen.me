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

type Which = 'cloudflare' | 'claude' | 'facts' | 'similar'
/** `mark`: the part of the text to put one's own in place of */
type Template = { name: string; system?: string; text: string; mark: string }
type Model = { label: string; can: string; limits: [what: string, much: string][]; placeholder: string; templates: Template[] }
type Answer = { text: string; notes: string[] }

const n = (x: number) => x.toLocaleString('de')
const percent = (x: number) => `${Math.round(x * 100)} %`
/** https://developers.cloudflare.com/workers-ai/platform/pricing/ for gemma-4-26b-a4b-it, per token */
const NEURONS_IN = 9091 / 1e6, NEURONS_OUT = 27273 / 1e6, FREE = 10_000

const SENTENCE = 'Lea arbeitet seit Mai 2021 bei Radwerk und mag Erdbeermarmelade'
/** The very same as for a new fact (toRead in factAi.ts), with an invented address book. */
const fact = (): Template => {
  const { system, prompt } = factsTask([{ id: '1', text: SENTENCE, writer: 'Anna', known: [{ id: 'lea', name: 'Lea Berg' }, { id: 'jonas', name: 'Jonas Falk' }] }])
  return { name: 'Fakt', system, text: prompt, mark: SENTENCE }
}
const QUESTION = 'Was schenke ich jemandem, der gern wandert und Marmelade mag?'
const cloudTemplates = [fact(), { name: 'Freie Frage', system: 'Antworte auf Deutsch in höchstens drei Sätzen.', text: QUESTION, mark: QUESTION }]
const asked: Model['limits'] = [
  ['Antwort', `höchstens ${n(MAX_ANSWER)} Tokens`],
  ['Eingabe hier', `höchstens ${n(MAX_PROMPT)} Zeichen`],
  ['Wartezeit', `höchstens ${READ_TIMEOUT / 1000} Sekunden`],
  ['Fakten in der App', `${MAX_FACTS} auf einmal, je ${n(MAX_TEXT)} Zeichen`],
]

const MODELS: Record<Which, Model> = {
  cloudflare: {
    label: 'Cloudflare',
    can: 'Gemma 4 26B in der Cloud. Antwortet frei auf alles.',
    limits: [
      ['Eingabe und Antwort', '256.000 Tokens zusammen'],
      ...asked,
      ['Kostenlos am Tag', `${n(FREE)} Neuronen für die ganze App, etwa 1,1 Mio. Tokens Eingabe oder 366.000 Tokens Antwort`],
    ],
    placeholder: 'Frag etwas',
    templates: cloudTemplates,
  },
  claude: {
    label: 'Claude',
    can: 'Claude Haiku 5.5 in der Cloud. Antwortet frei auf alles.',
    limits: [['Eingabe und Antwort', '1 Mio. Tokens zusammen'], ...asked, ['Kosten je 1 Mio. Tokens', '0,10 $ Eingabe, 0,50 $ Antwort']],
    placeholder: 'Frag etwas',
    templates: cloudTemplates,
  },
  facts: {
    label: 'Fakten',
    can: 'GLiNER 2.5 auf diesem Gerät. Kann nicht frei antworten: Es findet im Text nur Personen, Organisationen, Orte und Dinge und eine Haltung wie „mag“.',
    limits: [
      ['Eingabe', 'gut bis etwa 1.000 Zeichen, bei längeren Texten übersieht es viel. Höchstens 4.096 Tokens'],
      ['Dauer im Test', 'ein Satz 5 Sekunden, 1.000 Zeichen 8, 4.000 Zeichen 33'],
      ['Menge', 'unbegrenzt, auch offline'],
    ],
    placeholder: 'Ein Satz',
    templates: [{ name: 'Fakt', text: SENTENCE, mark: SENTENCE }],
  },
  similar: {
    label: 'Ähnliches',
    can: 'EmbeddingGemma 2 auf diesem Gerät. Kann nicht frei antworten: Es sortiert nur Texte danach, wie gut sie zur ersten Zeile passen.',
    limits: [
      ['Eingabe', `${n(MAX_TEXT)} Zeichen je Zeile, der Rest wird abgeschnitten`],
      ['Menge', 'unbegrenzt, auch offline'],
      ['Gerät', 'braucht WebGPU'],
    ],
    placeholder: 'Erste Zeile: wonach gesucht wird\nDarunter: ein Text je Zeile',
    templates: [{ name: 'Fakten durchsuchen', text: 'Wer isst gern Süßes?\nLea mag Erdbeermarmelade\nJonas arbeitet bei Radwerk\nMira wünscht sich ein Fernrohr', mark: 'Wer isst gern Süßes?' }],
  },
}
const KINDS = { person: 'Person', org: 'Organisation', place: 'Ort', thing: 'Ding' }
const STANCES: Record<string, string> = { like: 'mag', dislike: 'mag nicht', avoid: 'verträgt nicht', wish: 'wünscht sich', can: 'kann', has: 'hat' }

async function ask(which: Which, system: string, text: string, signal: AbortSignal): Promise<Answer> {
  if (which === 'facts') {
    const [found] = await factModel.run([text])
    const spans = found.spans.toSorted((a, b) => a.from - b.from).map((s) => `${KINDS[s.kind]}: ${text.slice(s.from, s.to)} (${percent(s.sure)})`)
    return { text: [...spans, `Haltung: ${STANCES[found.stance] ?? 'keine'} (${percent(found.sure)})`].join('\n'), notes: [] }
  }
  if (which === 'similar') {
    const [query, ...texts] = text.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!texts.length) throw new Error('Es fehlt ein Text ab der zweiten Zeile')
    const [first, ...vectors] = await similarModel.run([embedText({ query }), ...texts.map((t) => embedText({ text: t }))])
    return { text: similar(first, vectors).map((s) => `${percent(s.score)}  ${texts[s.index]}`).join('\n'), notes: [] }
  }
  const a = await askPlain(which, system, text, signal)
  const known = a.tokensIn !== undefined && a.tokensOut !== undefined
  return {
    text: a.text || '(leer)',
    notes: [
      a.by,
      ...(known ? [`${n(a.tokensIn!)} Tokens Eingabe, ${n(a.tokensOut!)} Antwort`] : []),
      ...(known && which === 'cloudflare' ? [`etwa ${n(Math.ceil(a.tokensIn! * NEURONS_IN + a.tokensOut! * NEURONS_OUT))} von ${n(FREE)} Neuronen`] : []),
      ...(a.cut ? ['abgeschnitten, weil zu lang'] : []),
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
  const model = MODELS[which], cloud = which === 'cloudflare' || which === 'claude'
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
      got = { ...a, notes: [...a.notes, `${((performance.now() - start) / 1000).toLocaleString('de', { maximumFractionDigits: 1 })} Sekunden`] }
    } catch (err) {
      got = { error: err instanceof TypeError ? 'Keine Verbindung' : String((err as Error)?.message ?? err) }
    }
    if (mine.signal.aborted) return
    setAnswer(got)
    setBusy(null)
  }

  return (
    <SheetDialog open={open} onOpenChange={show} label="AI-Playground" className="sm:max-w-xl">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => show(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="AI-Playground"
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-1 pb-6">
          <div className="mx-3 mb-4">
            <Segmented
              label="Modell"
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
                <LocalRow key={which} name="Modell auf diesem Gerät" note="Einmal laden" model={which === 'facts' ? factModel : similarModel} open={open} />
              </div>
            )}
          </Group>

          <Group
            title="Eingabe"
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
                <span className="mb-1 block text-xs text-muted-foreground">Anweisung</span>
                <Textarea value={system} onChange={(e) => setSystem(e.target.value)} placeholder="Wie das Modell antworten soll (optional)" className="max-h-32" />
              </label>
            )}
            <div className="p-3">
              <Textarea
                ref={field}
                aria-label="Text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void send()}
                placeholder={model.placeholder}
                className="max-h-64 min-h-24"
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className={tooLong ? 'text-xs text-destructive tabular-nums' : 'text-xs text-muted-foreground tabular-nums'}>{n(length)} Zeichen</span>
                {busy ? (
                  <Button variant="secondary" onClick={stop}>
                    <Loader className="animate-spin" /> Abbrechen
                  </Button>
                ) : (
                  <Button disabled={!there || tooLong || !text.trim()} onClick={() => void send()}>
                    Senden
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
              <Group title="Antwort">
                <p className="p-3 text-sm break-words whitespace-pre-wrap select-text">{answer.text}</p>
                <p className="px-3 py-2 text-xs text-muted-foreground">{answer.notes.join(' · ')}</p>
              </Group>
            ))}

          <Group title="Limits">
            {model.limits.map(([what, much]) => (
              <Line key={what} name={what}>
                {much}
              </Line>
            ))}
          </Group>
          {cloud && <p className="mx-6 text-xs text-muted-foreground">Ein Token sind im Deutschen etwa 3 bis 4 Zeichen.</p>}
        </div>
      </div>
    </SheetDialog>
  )
}
