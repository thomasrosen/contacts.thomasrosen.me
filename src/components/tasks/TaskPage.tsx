import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ThingAreas } from '@/components/AreaPicker'
import { CalendarDays, Checklist, ChevronRight, Expand, Link, Trash, Undo } from '@/components/icons'
import { Notice } from '@/components/Notice'
import { RowText } from '@/components/ListRow'
import { useApp } from '@/context'
import { pageIs } from '@/hooks/useEditing'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { dayText } from '@/i18n/when'
import { cn } from '@/lib/utils'
import { createEvent, liveEvents, searchEvents, startsAt, whenText } from '@/model/events'
import { useMediaTexts } from '@/model/mediaText'
import { addNote, changeNote, noteDocument, noteText } from '@/model/notes'
import { createThing, displayName, getThing, nextTo, personSubInfo, propsOf, removeProp, resolveWho, setVal, val, whoName } from '@/model/ops'
import { splitFullName } from '@/model/vcardImport'
import { KIND, type YProp, type YThing } from '@/model/schema'
import { allSubTasks, assigneesOf, assignTask, createTask, deleteTask, eventsOfTask, isEmptyTask, linkableTasks, linkTaskEvent, mainTaskOf, restoreTask, searchTasks, setMainTask, setTaskApprox, setTaskDate, subTasks, taskOf, unassignTask, unlinkTaskEvent, dueText, type TaskInfo } from '@/model/tasks'
import { useUi } from '@/state/ui'
import { DateTile } from '../EventRow'
import { Hero, titleClass } from '../Columns'
import { DocumentsGroup } from '../doc/DocumentsGroup'
import { AddRow, addRowClass, Group, RemoveButton } from '../Grouped'
import { IconButton } from '../IconButton'
import { Markdown } from '../Markdown'
import { NoteInput, openNote } from '../NoteCard'
import { OrgCategoriesRow } from '../OrgCategories'
import { PersonPicker } from '../PersonPicker'
import { PickExisting } from '../PickExisting'
import { ThingAvatar } from '../ThingAvatar'
import { UsageFooter } from '../Usage'
import { FixedDate, WhenInput } from '../WhenInput'
import { NewTaskRow, TaskCheck, TaskCircle, TaskRow } from './parts'

/** One that was made and left without a word goes away again. */
function useNoEmpty(id: string) {
  const { doc, user } = useApp()
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      // not at once: it may only have moved from the panel to a page of its own
      setTimeout(() => !here.current && !document.querySelector(`[data-task-page="${CSS.escape(id)}"]`) && isEmptyTask(doc, id) && deleteTask(doc, user, id), 300)
    }
  }, [doc, user, id])
}

/** A task: everything about it, always ready to be changed. */
export function TaskPage({ id }: { id: string }) {
  const { doc, user, select } = useApp()
  useDocVersion(doc, { throttleMs: 150 })
  useNoEmpty(id)
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const task = taskOf(id, t), main = mainTaskOf(doc, id), steps = allSubTasks(doc, id), deleted = !!t.get('deletedAt')
  const leave = () => (pageIs(id) ? useUi.getState().leave() : select(main ? { kind: 'task', id: main.id } : { kind: 'none' }))
  return (
    <div data-task-page={id} className="pb-8">
      <Hero picture={<TaskCheck task={task} large />}>
        <Title t={t} />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          {tr('common.task')}
          {task.done && ` · ${tr('tasks.done-on', { when: dayText(task.done) })}`}
          <ThingAreas thing={t} />
        </p>
        <OrgCategoriesRow thing={t} />
      </Hero>
      {deleted && <Notice tone="danger" className="mx-3 mb-4">{tr('common.deleted-by', { t: whoName(doc, t.get('deletedBy')) })}</Notice>}
      <Description t={t} />
      <People task={task} />
      <Group help="dates" title={tr('common.date')}>
        <FixedDate label={tr('data.due')}>
          <WhenInput value={task.due} approx={task.dueApprox} onValue={(v) => setTaskDate(doc, user, t, 'due', v)} onApprox={(v) => setTaskApprox(doc, user, t, 'due', v)} end />
        </FixedDate>
        <FixedDate label={tr('data.created')}>
          <WhenInput value={task.created} approx={task.createdApprox} onValue={(v) => setTaskDate(doc, user, t, 'created', v)} onApprox={(v) => setTaskApprox(doc, user, t, 'created', v)} />
        </FixedDate>
      </Group>
      {main && (
        <Group title={tr('common.belongs-to')}>
          <Linked pick={main.id} remove={tr('tasks.unlink-main')} onRemove={() => setMainTask(doc, user, id, '')} onOpen={() => select({ kind: 'task', id: main.id })} icon={<Checklist className="size-5 shrink-0 text-muted-foreground" />} title={main.title} sub={dueText(main)} />
        </Group>
      )}
      <Steps task={task} />
      <Events task={task} />
      <DocumentsGroup id={id} />
      <Group>
        <button
          className={cn(addRowClass, !deleted && 'text-destructive')}
          onClick={() => {
            if (deleted) return restoreTask(doc, user, id)
            deleteTask(doc, user, id)
            leave()
          }}
        >
          {deleted ? <Undo className="size-4" /> : <Trash className="size-4" />}
          {deleted ? tr('common.restore') : steps.length ? tr('tasks.delete-with', { n: steps.length }) : tr('tasks.delete')}
        </button>
      </Group>
      <UsageFooter id={id} stamps={t} />
    </div>
  )
}

/** Its name, written right where it stands. */
function Title({ t }: { t: YThing }) {
  const { doc, user } = useApp(), title = val(t, 'title')
  const [fresh] = useState(!title)
  return (
    <textarea
      rows={1}
      autoFocus={fresh}
      value={title}
      aria-label={tr('common.title')}
      placeholder={tr('tasks.title-example')}
      className={cn(titleClass, 'field-sizing-content block w-full resize-none bg-transparent text-center text-balance wrap-anywhere outline-none placeholder:text-muted-foreground/60')}
      onChange={(e) => setVal(doc, user, t, 'title', e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), e.currentTarget.blur())}
    />
  )
}

/** What it is about: notes of the task, each a document that can also be opened large. Read here, a click writes in it. */
function Description({ t }: { t: YThing }) {
  const { doc, user } = useApp()
  useMediaTexts()
  const notes = propsOf(t, 'note').filter(([id, p]) => noteText(id, p).trim())
  return (
    <Group help="tasks" title={tr('tasks.description')}>
      {notes.length ? notes.map(([id, p]) => <Written key={id} t={t} id={id} prop={p} />) : <Writing onDone={(text) => text && void addNote(doc, user, t, text)} />}
    </Group>
  )
}
function Written({ t, id, prop }: { t: YThing; id: string; prop: YProp }) {
  const { doc, user } = useApp(), [writing, setWriting] = useState(false), text = noteText(id, prop)
  const done = (now: string | null) => {
    if (now === '') removeProp(doc, user, t, id)
    else if (now !== null && now !== text) void changeNote(user, t, id, prop, now)
    setWriting(false)
  }
  if (writing) return <div className="p-3"><NoteInput empty start={text} placeholder={tr('tasks.description')} onDone={done} /></div>
  return (
    <div className="flex items-start gap-1 pr-1.5">
      <div
        role="button"
        tabIndex={0}
        title={tr('common.edit')}
        className="min-w-0 flex-1 cursor-text py-2.5 pl-3 text-left text-sm wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => !getSelection()?.toString() && setWriting(true)}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && (e.preventDefault(), setWriting(true))}
      >
        <Markdown text={text} />
      </div>
      <IconButton className="mt-0.5" title={tr('tasks.description-open')} onClick={() => void noteDocument(user, t, id, prop).then(openNote)}>
        <Expand className="size-4" />
      </IconButton>
    </div>
  )
}
function Writing({ onDone }: { onDone: (text: string | null) => void }) {
  const [writing, setWriting] = useState(false)
  if (!writing) return <AddRow label={tr('tasks.description-add')} onClick={() => setWriting(true)} />
  return <div className="p-3"><NoteInput placeholder={tr('tasks.description')} onDone={(text) => (onDone(text), setWriting(false))} /></div>
}

/** Who is responsible for it. */
function People({ task }: { task: TaskInfo }) {
  const { doc, user, clickThing } = useApp(), people = assigneesOf(doc, task.t), me = resolveWho(doc, user)
  const put = (id: string) => assignTask(doc, user, task.t, id)
  return (
    <Group title={tr('tasks.responsible')}>
      {people.map(({ id }) => {
        const p = getThing(doc, id)
        return <Linked key={id} pick={id} remove={tr('common.remove-named', { name: displayName(p) })} onRemove={() => unassignTask(doc, user, task.t, id)} onOpen={() => clickThing(id, false)} icon={<ThingAvatar thing={p} size={36} />} title={displayName(p)} sub={personSubInfo(doc, id, p)} />
      })}
      {!people.some((p) => p.id === me) && <AddRow label={tr('tasks.assign-me')} onClick={() => put(me)} />}
      <PersonPicker label={tr('tasks.assign')} exclude={people.map((p) => p.id)} kinds={[KIND.person]} onPick={put} onCreate={(name) => put(nextTo(doc, [task.id], () => createThing(doc, user, KIND.person, splitFullName(name))))} />
    </Group>
  )
}

/** What it is made of: tasks of their own that stand below it. */
function Steps({ task }: { task: TaskInfo }) {
  const { doc, user } = useApp(), [linking, setLinking] = useState(false)
  const steps = subTasks(doc, task.id), done = steps.filter((x) => x.done).length
  return (
    <Group title={tr('tasks.sub')} action={steps.length > 0 && <span className="text-xs text-muted-foreground tabular-nums">{tr('tasks.sub-progress', { done, n: steps.length })}</span>}>
      {steps.map((x) => (
        <div key={x.id}>
          <TaskRow task={x} steps={(up) => subTasks(doc, up.id)} />
        </div>
      ))}
      {linking ? (
        <PickExisting
          placeholder={tr('tasks.search')}
          empty={tr('tasks.none-fitting')}
          find={(q) => searchTasks(doc, linkableTasks(doc, task.id), q).map((x) => ({ id: x.id, title: x.title, sub: dueText(x), icon: <TaskCircle done={!!x.done} /> }))}
          onPick={(id) => setMainTask(doc, user, id, task.id)}
          onNew={(title) => createTask(doc, user, { title, main: task.id })}
          onDone={() => setLinking(false)}
        />
      ) : (
        <NewTaskRow
          placeholder={tr('tasks.sub-add')}
          onAdd={(title) => createTask(doc, user, { title, main: task.id })}
          end={
            <IconButton title={tr('tasks.sub-link')} onClick={() => setLinking(true)}>
              <Link className="size-4.5" />
            </IconButton>
          }
        />
      )}
    </Group>
  )
}

/** The events it is for. */
function Events({ task }: { task: TaskInfo }) {
  const { doc, user, select } = useApp(), [linking, setLinking] = useState(false)
  const events = eventsOfTask(doc, task.t), there = new Set(events.map((e) => e.id))
  // those around now first: a task is mostly about what comes
  const near = () => liveEvents(doc).filter((e) => !there.has(e.id)).map((e) => ({ e, away: Math.abs((startsAt(e) ?? Infinity) - Date.now()) })).sort((a, b) => (a.away === b.away ? 0 : a.away - b.away)).map((x) => x.e)
  return (
    <Group title={tr('common.events')}>
      {events.map((e) => (
        <Linked key={e.id} pick={e.id} remove={tr('tasks.unlink-event', { title: e.title })} onRemove={() => unlinkTaskEvent(doc, user, task.t, e.id)} onOpen={() => select({ kind: 'event', id: e.id })} icon={<DateTile event={e} size={36} />} title={e.title} sub={whenText(e) || tr('common.no-date-yet')} />
      ))}
      {linking ? (
        <PickExisting
          placeholder={tr('subEvents.search')}
          empty={tr('subEvents.none-fitting')}
          find={(q) => searchEvents(doc, near(), q).map((e) => ({ id: e.id, title: e.title, sub: whenText(e) || tr('common.no-date-yet'), icon: <CalendarDays className="size-5 shrink-0 text-muted-foreground" /> }))}
          onPick={(id) => linkTaskEvent(doc, user, task.t, id)}
          onNew={(title) => {
            const id = createEvent(doc, user)
            setVal(doc, user, getThing(doc, id)!, 'title', title)
            linkTaskEvent(doc, user, task.t, id)
          }}
          onDone={() => setLinking(false)}
        />
      ) : (
        <AddRow label={tr('common.event-add')} onClick={() => setLinking(true)} />
      )}
    </Group>
  )
}

const Linked = ({ pick, icon, title, sub, remove, onRemove, onOpen }: { pick: string; icon: ReactNode; title: string; sub: string; remove: string; onRemove: () => void; onOpen: () => void }) => (
  <div data-pick={pick} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50 [&>button:first-child]:mt-0">
    <RemoveButton title={remove} onClick={onRemove} />
    <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onOpen}>
      {icon}
      <RowText title={title} sub={sub} />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
    </button>
  </div>
)
