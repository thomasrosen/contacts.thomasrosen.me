import { create } from 'zustand'
import { useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { Check, CalendarDays, Checklist } from '@/components/icons'
import { cn } from '@/lib/utils'
import { getThing, displayName } from '@/model/ops'
import { allSubTasks, assigneesOf, dueText, eventsOfTask, isOverdue, labelsOfTask, mainTaskOf, setTaskDone, subTasks, type TaskInfo } from '@/model/tasks'
import { Mark } from '../Mark'
import { ThingSign } from '../AreaPicker'
import { ThingAvatar } from '../ThingAvatar'

/** So long a task that was just ticked off stays where it is, to take it back. */
const STAYS = 2200
const useTicked = create<{ ids: string[] }>(() => ({ ids: [] }))
/** Tasks ticked off a moment ago: lists still show them where they were. */
export const useJustTicked = () => useTicked((s) => s.ids)

/**
 * The circle of a task: empty while it is open, green when done; between the two it fills and the check mark is drawn
 * (`.task-circle` in index.css). `hint`: open with a faint check mark, which says what a large one is for. `pop`: just ticked off.
 */
export const TaskCircle = ({ done, late, hint, pop, className }: { done: boolean; late?: boolean; hint?: boolean; pop?: boolean; className?: string }) => (
  <span aria-hidden data-done={done || undefined} data-pop={pop || undefined} className={cn('task-circle relative flex size-5.5 shrink-0 items-center justify-center rounded-full border-[1.5px] text-white [&_svg]:absolute [&_svg]:size-[70%]', done ? 'border-(--done)' : late ? 'border-red-500' : 'border-muted-foreground/50', className)}>
    {hint && <Check className="text-foreground opacity-10" />}
    <span className="task-fill absolute -inset-px rounded-full bg-(--done)" />
    <Check bold className="task-mark" />
  </span>
)

/** The circle to tick it off. */
export function TaskCheck({ task, large }: { task: TaskInfo; /** at the top of its page */ large?: boolean }) {
  const { doc, user } = useApp(), done = !!task.done, pop = useJustTicked().includes(task.id)
  const tick = () => {
    const ids = [task.id, ...allSubTasks(doc, task.id).map((x) => x.id)]
    setTaskDone(doc, user, task.id, !done)
    useTicked.setState((s) => ({ ids: done ? s.ids.filter((id) => !ids.includes(id)) : [...s.ids, ...ids] }))
    if (!done) setTimeout(() => useTicked.setState((s) => ({ ids: s.ids.filter((id) => !ids.includes(id)) })), STAYS)
  }
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={`${done ? tr('tasks.untick') : tr('tasks.tick')}: ${task.title}`} title={done ? tr('tasks.untick') : tr('tasks.tick')} className={cn('group/check flex shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/40', large ? 'size-24' : 'mt-0.5 size-9')} onClick={tick}>
      <TaskCircle done={done} late={!done && isOverdue(task)} hint={large} pop={done && pop} className={cn('group-hover/check:border-(--done)', large && 'size-full border-[2.5px]')} />
    </button>
  )
}

/** When it is due, how many steps are done, its events and its labels, small in one line. `label` false: the labels stand elsewhere. */
export function TaskFacts({ task, labels = true, main }: { task: TaskInfo; labels?: boolean; /** also the task it is a step of */ main?: boolean }) {
  const { doc } = useApp()
  const due = dueText(task), steps = subTasks(doc, task.id), events = eventsOfTask(doc, task.t), of = main ? mainTaskOf(doc, task.id) : undefined
  const shown = [
    of && <span key="main" className="truncate">{tr('common.part-of', { title: of.title })}</span>,
    due && <span key="due" className={cn('truncate', !task.done && isOverdue(task) && 'text-red-600 dark:text-red-400')}>{due}</span>,
    steps.length > 0 && <Fact key="steps" icon={<Checklist />} title={tr('tasks.sub-progress', { done: steps.filter((x) => x.done).length, n: steps.length })}>{`${steps.filter((x) => x.done).length}/${steps.length}`}</Fact>,
    ...events.map((e) => <Fact key={e.id} icon={<CalendarDays />}>{e.title}</Fact>),
    ...(labels ? labelsOfTask(doc, task.t) : []).map((c) => <Fact key={c.id} icon={<Mark mark={c.mark} />}>{c.label}</Fact>),
  ].filter(Boolean)
  return shown.length ? <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">{shown}</span> : null
}
const Fact = ({ icon, title, children }: { icon: ReactNode; title?: string; children: ReactNode }) => (
  <span title={title} className="flex max-w-full min-w-0 items-center gap-1 tabular-nums [&_svg]:size-3.5 [&_svg]:shrink-0">
    {icon}
    <span className="truncate">{children}</span>
  </span>
)

/** How many of those responsible are shown with their picture. */
const FACES = 3
/** Who is responsible, as small pictures. */
function Responsible({ task }: { task: TaskInfo }) {
  const { doc } = useApp(), people = assigneesOf(doc, task.t).map((p) => getThing(doc, p.id)!)
  if (!people.length) return null
  const names = tr('tasks.responsible-are', { names: people.map(displayName).join(', ') })
  return (
    <span role="img" aria-label={names} title={names} className="flex h-10 shrink-0 items-center -space-x-1.5">
      {people.slice(0, FACES).map((t, i) => <ThingAvatar key={i} thing={t} size={24} className="ring-2 ring-background" />)}
      {people.length > FACES && <span className="pl-2.5 text-xs text-muted-foreground tabular-nums">+{people.length - FACES}</span>}
    </span>
  )
}

/** One task in a list: its circle, its name and what is known about it; below it its steps, a bit to the right. */
export function TaskRow({ task, steps, depth = 0, end, labels, main }: { task: TaskInfo; /** its steps to show, for each of them again */ steps?: (task: TaskInfo) => TaskInfo[]; depth?: number; /** at the right */ end?: ReactNode; labels?: boolean; main?: boolean }) {
  const { select, selection } = useApp(), open = selection.kind === 'task' && selection.id === task.id
  return (
    <>
      <div data-pick={task.id} className={cn('flex items-start gap-1 pr-3 hover:bg-muted/50', open && 'bg-primary/5')} style={{ paddingLeft: `${0.375 + Math.min(depth, 4) * 1.75}rem` }}>
        <TaskCheck task={task} />
        <button type="button" className="min-h-10 min-w-0 flex-1 py-2.5 text-left" aria-current={open || undefined} onClick={() => select({ kind: 'task', id: task.id })}>
          <span className={cn('block text-sm font-medium wrap-anywhere transition-colors duration-300', task.done && 'text-muted-foreground line-through decoration-muted-foreground/50')}>{task.title}<ThingSign thing={task.t} className="ml-1.5" /></span>
          <TaskFacts task={task} labels={labels} main={main} />
        </button>
        <Responsible task={task} />
        {end}
      </div>
      {steps?.(task).map((x) => <TaskRow key={x.id} task={x} steps={steps} depth={depth + 1} labels={labels} />)}
    </>
  )
}

/** The last line of a list of tasks: what is typed becomes one, and the next can follow right away. */
export function NewTaskRow({ placeholder = tr('tasks.new'), onAdd, end }: { placeholder?: string; onAdd: (title: string) => void; /** at the right while nothing is typed */ end?: ReactNode }) {
  const [title, setTitle] = useState('')
  const add = () => {
    if (title.trim()) onAdd(title.trim())
    setTitle('')
  }
  return (
    <div className="flex items-center gap-1 pr-3 pl-1.5">
      <span className="flex size-9 shrink-0 items-center justify-center" aria-hidden>
        <span className="size-5.5 rounded-full border-[1.5px] border-dashed border-muted-foreground/50" />
      </span>
      <input
        value={title}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="done"
        className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') add()
          if (e.key === 'Escape') (e.stopPropagation(), setTitle(''))
        }}
      />
      {!title && end}
    </div>
  )
}
