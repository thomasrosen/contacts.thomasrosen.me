import { nameOfWord, noteLanguage, wordText } from '@/model/words'
import { stampText } from '@/i18n/when'
import { tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { Copy, ExternalLink, Info, MessageSquare, Pencil } from '@/components/icons'
import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { addressText, partsOf } from '@/model/address'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem } from '@/components/ui/menu'
import { formatApproxDate, formatPeriod, parseApprox, parseDateParts } from '@/model/period'
import { profileOf } from '@/model/ops'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { PERSON_FIELDS, type FieldDef } from '@/model/fields'
import { labelKey, personLabels } from '@/model/places'
import { shownValue } from '@/model/legalForms'
import { whoName, addProp, beforeTextEdit, deletedPropsOf, historyOf, propValue, rememberLabel, removeProp, setProp, storedLabels } from '@/model/ops'
import type { HistoryItem, YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { RemoveButton, useReadOnly } from './Grouped'
import { noCallout } from './PersonActions'
import { Markdown } from './Markdown'
import { ProfileValue } from './ProfileValue'
import { SourceMark } from './Sources'
import { SocialPhotoImport } from './SocialPhotoImport'
import { SocialServicePicker } from './SocialServices'
import { TextSuggest } from './TextSuggest'
import { DateInput } from './DateInput'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { FieldPeople } from './FieldPeople'

// the editor (CodeMirror) is loaded on demand, so starting the app stays as fast as before
const loadNoteEditor = () => import('./NoteEditor')
const NoteEditor = lazy(() => loadNoteEditor().then((m) => ({ default: m.NoteEditor })))
// fetched in the background shortly after start, so the first note opens without a flash
setTimeout(() => void loadNoteEditor(), 3000)

export const fmtTime = (t?: unknown) =>
  typeof t === 'number' ? stampText(t) : '–'

// ------------------------------------------------------------------ info / history

const CONFLICT_FIELD: Record<string, string> = { value: tr('field.changed'), label: tr('field.label-changed'), comment: tr('field.comment-changed') }
/** when a history value stopped being current: when the next newer regular entry was written */
const until = (history: HistoryItem[], i: number) => history.slice(0, i).findLast((e) => !e.conflict)?.at

/** An earlier value as it was shown: bold and italic in notes, addresses with their parts. */
const shownText = (key: unknown, value: string, parts: Record<string, string> = {}) =>
  key === 'note' ? value && <Markdown text={value} /> : addressText(shownValue(key, value), parts)

/** Tiny, unobtrusive "i": who changed this field when, and its earlier values. */
export function InfoButton({ prop, thing, fieldKey, className }: { prop?: YProp; thing?: YThing; fieldKey?: string; className?: string }) {
  const { doc } = useApp()
  const read = useReadOnly()
  const source = <SourceMark of={prop} value={prop ? propValue(prop) : ''} className="mt-1.5" />
  if (read) return source
  const history = prop ? historyOf(prop) : []
  const removed = thing && fieldKey ? deletedPropsOf(thing, fieldKey).slice(0, 10) : []
  return (
    <>
    {source}
    <Popover>
      <PopoverTrigger
        className={cn('mt-1.5 shrink-0 text-muted-foreground/40 hover:text-muted-foreground', className)}
        title={tr('common.changes')}
        disabled={!prop && !removed.length}
      >
        <Info className="size-3" />
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3 text-xs" align="end">
        {prop && (
          <div className="grid gap-0.5">
            <p>
              {trx('field.changed-by', { x: <b>{fmtTime(prop.get('updatedAt'))}</b> })} <b>{whoName(doc, prop.get('updatedBy'))}</b>
            </p>
            <p className="text-muted-foreground">
              {tr('field.created-by', { prop: fmtTime(prop.get('createdAt')), prop2: whoName(doc, prop.get('createdBy')) })}
            </p>
          </div>
        )}
        {history.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 font-medium">{tr('field.earlier-values')}</p>
            <ul className="grid max-h-52 gap-1.5 overflow-y-auto">
              {history.map((h, i) => (
                <li key={i} className="rounded-md bg-muted px-2 py-1">
                  <span className="block break-words whitespace-pre-wrap">
                    {h.label && <span className="mr-1 text-muted-foreground">{wordText(doc, h.label)}:</span>}
                    {shownText(prop?.get('key'), h.value, h.extra) || <i className="text-muted-foreground">{tr('field.empty')}</i>}
                    {h.extra && (h.extra.start || h.extra.end) && <span className="block text-muted-foreground">{formatPeriod(h.extra.start ?? '', h.extra.end ?? '')}</span>}
                  </span>
                  {h.comment && <span className="block text-muted-foreground italic"><Markdown text={h.comment} /></span>}
                  {h.conflict ? (
                    <span className="text-3xs text-amber-700 dark:text-amber-400">
                      {tr('field.at-same-time')} {CONFLICT_FIELD[h.field ?? 'value'] ?? tr('field.changed')}
                      {h.by ? <> {tr('field.overwritten-by', { by: whoName(doc, h.by), at: fmtTime(h.at) })}</> : tr('field.overwritten', { at: fmtTime(h.at) })}
                    </span>
                  ) : (
                    <span className="text-3xs text-muted-foreground">
                      {tr('field.until-changed-by', { x: fmtTime(until(history, i) ?? prop?.get('updatedAt')), by: whoName(doc, h.by) })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {prop && !history.length && <p className="mt-2 text-muted-foreground">{tr('field.no-earlier-values')}</p>}
        {removed.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 font-medium">{tr('field.deleted-entries')}</p>
            <ul className="grid max-h-40 gap-1.5 overflow-y-auto">
              {removed.map(([id, p]) => (
                <li key={id} className="rounded-md bg-muted px-2 py-1">
                  <span className="block break-words">
                    {p.get('label') ? <span className="mr-1 text-muted-foreground">{wordText(doc, String(p.get('label')))}:</span> : null}
                    {shownText(p.get('key'), propValue(p), partsOf(p)) || shownText(p.get('key'), historyOf(p)[0]?.value ?? '') || '–'}
                  </span>
                  <span className="text-3xs text-muted-foreground">
                    {tr('field.deleted-by', { p: fmtTime(p.get('deletedAt')), p2: whoName(doc, p.get('deletedBy')) })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
    </>
  )
}

// ------------------------------------------------------------------ labels

/** Label suggestions of a field: its defaults plus (unless it keeps to its own) labels anyone in this address book typed. */
export function labelSuggestions(doc: Y.Doc, def: FieldDef) {
  // what an address is to a person can be edited (settings → Ortskategorien)
  if (def === PERSON_FIELDS.adr) return personLabels(doc).map((l) => l.label).filter(Boolean)
  return [...new Set([...(def.labels ?? []), ...(def.ownLabelsOnly ? [] : storedLabels(doc, def.key))])]
}

/** Editable label with suggestions (a combobox): pick one or type a new one. */
export function LabelInput({
  def,
  value,
  onChange,
  className,
  inputClassName,
  placeholder = tr('field.label'),
  showTrigger,
}: {
  def: FieldDef
  value: string
  onChange: (v: string) => void
  className?: string
  inputClassName?: string
  placeholder?: string
  showTrigger?: boolean
}) {
  const { doc } = useApp()
  const read = useReadOnly()
  if (read) return value ? <span className="block truncate text-xs text-muted-foreground">{wordText(doc, value)}</span> : null
  const emoji = def === PERSON_FIELDS.adr ? (l: string) => personLabels(doc).find((x) => x.key === labelKey(nameOfWord(doc, l)))?.emoji : undefined
  return (
    <TextSuggest
      mark={emoji}
      className={className ?? 'mt-0.5 w-24 shrink-0'}
      inputClassName={cn('truncate text-primary placeholder:text-primary/50', inputClassName)}
      suggestions={labelSuggestions(doc, def).map((l) => wordText(doc, l))}
      value={wordText(doc, value)}
      placeholder={placeholder}
      showTrigger={showTrigger}
      title={tr('field.label-hint')}
      onChange={(v) => onChange(nameOfWord(doc, v))}
      onBlur={(v) => {
        const name = nameOfWord(doc, v)
        // one that nobody had before is in the language it was typed in
        if (!labelSuggestions(doc, def).includes(name)) noteLanguage(doc, name)
        rememberLabel(doc, def.key, name)
      }}
    />
  )
}

// ------------------------------------------------------------------ rows

/** Online profiles show their link themselves (ProfileValue). */
function linkFor(key: string, value: string): string | null {
  const v = value.trim()
  if (!v) return null
  if (key === 'url') return /^https?:\/\//.test(v) ? v : `https://${v}`
  if (key === 'email') return `mailto:${v}`
  if (key === 'tel') return `tel:${v.replace(/\s/g, '')}`
  return null
}

/** What a right click or long press on a row that is only looked at offers. */
export function RowMenu({ copy, children }: { copy: string; children: ReactNode }) {
  const editThing = useEditThing()
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className={cn('relative', noCallout)} />}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {copy && (
          <MenuItem onClick={() => void navigator.clipboard?.writeText(copy)}>
            <Copy /> {tr('common.copy')}
          </MenuItem>
        )}
        {editThing && (
          <MenuItem onClick={editThing}>
            <Pencil /> {tr('common.edit')}
          </MenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
/** Opens the page that is looked at for editing. */
export const EditThing = createContext<(() => void) | null>(null)
const useEditThing = () => useContext(EditThing)

/** A field to look at: what it is above, the value below, a link where it is one. */
function ShownProp({ def, prop, label }: { def: FieldDef; prop: YProp; label: string }) {
  const { doc } = useApp()
  const value = propValue(prop).trim(), comment = String(prop.get('comment') ?? ''), lang = String(prop.get('lang') ?? '')
  if (!value) return null
  const profile = def.key === 'social' ? profileOf(doc, label, value, lang) : null
  const href = profile ? profile.url : linkFor(def.key, value)
  const text = def.input === 'date' ? formatApproxDate(parseDateParts(value), parseApprox(String(prop.get('approx') ?? ''))) : (profile?.user ?? value)
  const body = (
    <>
      {label && <span className="block truncate text-xs text-muted-foreground">{wordText(doc, label)}</span>}
      <span className={cn('block text-sm break-words', href && 'text-primary')}>{text}</span>
      {comment && <span className="block text-xs break-words text-muted-foreground italic">{comment}</span>}
    </>
  )
  return (
    <RowMenu copy={profile?.url ?? value}>
      {href ? (
        <a href={href} {...(/^https?:/.test(href) ? { target: '_blank', rel: 'noreferrer' } : {})} className="block px-3 py-2 hover:bg-muted/50">
          {body}
        </a>
      ) : (
        <div className="px-3 py-2">{body}</div>
      )}
      <SourceMark of={prop} className="absolute top-2 right-3" />
    </RowMenu>
  )
}

/**
 * One field row: [–] [label] value, optional comment, link, comment and info buttons.
 * Without a propId it is an empty placeholder that creates the prop on first input
 * (render it with the same React key as the first real row so focus is kept).
 */
type PropRowProps = Parameters<typeof PropRowEdit>[0]
export function PropRow(p: PropRowProps) {
  const read = useReadOnly()
  if (!read) return <PropRowEdit {...p} />
  return p.prop ? <ShownProp def={p.def} prop={p.prop} label={String(p.prop.get('label') ?? '') || (p.fixedLabel ?? p.def.label)} /> : null
}
function PropRowEdit({
  thing,
  def,
  propId,
  prop,
  fixedLabel,
  captionAbove,
  indent,
  removable,
  autoFocus,
  defaultLabel,
}: {
  thing: YThing
  def: FieldDef
  propId?: string
  prop?: YProp
  /** small static caption instead of an editable label (e.g. "Vorname") */
  fixedLabel?: string
  /** show fixedLabel tiny above the value (only once filled) instead of in a column to the left */
  captionAbove?: boolean
  /** keep the room of the remove button, so values line up with removable rows */
  indent?: boolean
  removable: boolean
  autoFocus?: boolean
  defaultLabel?: string
}) {
  const { doc, user } = useApp()
  const value = prop ? propValue(prop) : ''
  const label = (prop?.get('label') as string) ?? ''
  const comment = (prop?.get('comment') as string) ?? ''
  const [commentOpen, setCommentOpen] = useState(false)
  const link = linkFor(def.key, value)

  const set = (field: 'value' | 'label' | 'comment' | 'approx' | 'lang', v: string) => {
    if (propId) setProp(doc, user, thing, propId, field, v)
    else if (v)
      addProp(
        doc,
        user,
        thing,
        def.key,
        field === 'value' ? { value: v, label: defaultLabel } : field === 'label' ? { label: v } : field === 'approx' ? { extra: { approx: v }, label: defaultLabel } : { comment: v, label: defaultLabel },
      )
  }

  const focus = useFieldFocus(propId)

  return (
    <div className="group flex items-start gap-2 px-3 py-1.5" {...focus}>
      {removable && propId ? <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} /> : indent ? <span className="w-5 shrink-0" /> : null}
      {captionAbove ? null : fixedLabel ? (
        <span className="mt-2 w-24 shrink-0 truncate text-2xs text-muted-foreground">{fixedLabel}</span>
      ) : def.key === 'social' ? (
        <SocialServicePicker value={propId ? label : (defaultLabel ?? '')} onChange={(v) => set('label', v)} />
      ) : def.labels ? (
        <LabelInput def={def} value={propId ? label : (defaultLabel ?? '')} onChange={(v) => set('label', v)} />
      ) : null}
      <div className="relative min-w-0 flex-1">
        <FieldPeople field={propId} />
        {captionAbove && def.optionalLabel && propId && (value || label) ? (
          // the caption is the label itself: click it to say what kind of name this is ("Dragname" …)
          <LabelInput
            def={def}
            value={label}
            onChange={(v) => set('label', v)}
            placeholder={fixedLabel ?? def.label}
            showTrigger={false}
            className="-mb-1 w-40 max-w-full pt-0.5"
            inputClassName="h-auto py-0 text-3xs leading-none text-muted-foreground/60 placeholder:text-muted-foreground/60 hover:text-muted-foreground focus:text-foreground"
          />
        ) : (
          captionAbove && fixedLabel && value && <span className="-mb-1 block pt-0.5 text-3xs leading-none text-muted-foreground/60">{fixedLabel}</span>
        )}
        {def.input === 'date' ? (
          <DateInput value={value} onChange={(v) => set('value', v)} approx={(prop?.get('approx') as string) ?? ''} onApprox={(v) => set('approx', v)} autoFocus={autoFocus} className="py-0.5" />
        ) : def.key === 'social' ? (
          <ProfileValue
            label={propId ? label : (defaultLabel ?? '')}
            value={value}
            lang={(prop?.get('lang') as string) ?? ''}
            autoFocus={autoFocus}
            onValue={(v) => set('value', v)}
            onLabel={(v) => set('label', v)}
            onLang={(v) => set('lang', v)}
          />
        ) : (
        <input
          className="w-full bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground/60"
          type={def.input === 'note' ? 'text' : def.input}
          value={value}
          placeholder={captionAbove ? def.label : (def.placeholder ?? def.label)}
          autoFocus={autoFocus}
          onChange={(e) => set('value', e.target.value)}
        />
        )}
        {(comment || commentOpen) && propId && (
          <input
            className="w-full bg-transparent pb-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
            value={comment}
            placeholder={tr('common.comment-example')}
            autoFocus={commentOpen && !comment}
            onChange={(e) => set('comment', e.target.value)}
            onBlur={() => setCommentOpen(false)}
          />
        )}
        {def.key === 'social' && propId && prop && <SocialPhotoImport thing={thing} propId={propId} prop={prop} label={label} value={value} />}
      </div>
      {link && (
        <a href={link} target="_blank" rel="noreferrer" className="mt-1.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground" title={tr('common.open')}>
          <ExternalLink className="size-3.5" />
        </a>
      )}
      {propId && (
        <button
          className={cn('mt-1.5 hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
          title={tr('common.comment')}
          onClick={() => setCommentOpen(true)}
        >
          <MessageSquare className="size-3.5" />
        </button>
      )}
      <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
    </div>
  )
}

/** A note (multi-line, merged character by character). */
export function NoteRow({ thing, propId, prop, removable, placeholder = tr('common.note'), focusEnd }: { thing: YThing; propId: string; prop: YProp; removable: boolean; placeholder?: string; focusEnd?: boolean }) {
  const { doc, user } = useApp()
  const text = prop.get('value')
  return (
    <div className="flex items-start gap-2 px-3 py-1">
      {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
      {text && typeof text === 'object' ? (
        <Suspense fallback={<p className="min-h-12 flex-1 py-2 text-sm whitespace-pre-wrap">{(text as Y.Text).toString()}</p>}>
          <NoteEditor
            ytext={text as Y.Text}
            field={propId}
            placeholder={placeholder}
            autoFocusEnd={focusEnd}
            onBeforeLocalEdit={(prev) => beforeTextEdit(doc, user, thing, propId, prev)}
          />
        </Suspense>
      ) : (
        <p className="flex-1 py-2 text-sm whitespace-pre-wrap"><Markdown text={String(text ?? '')} /></p>
      )}
      <InfoButton prop={prop} thing={thing} fieldKey="note" />
    </div>
  )
}
