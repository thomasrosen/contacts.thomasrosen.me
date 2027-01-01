import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Checklist, Columns, List, Plus } from '@/components/icons'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { number, tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { filteredTasks } from '@/model/filter'
import { getThing, resolveWho } from '@/model/ops'
import { labelsFor, type OrgCategory } from '@/model/places'
import { byDue, createTask, labelsOfTask, liveTasks, moveTaskLabel, ownTasks, responsibleFor, subTasks, TASK_TIMES, timeOf, type TaskInfo, type TaskTime } from '@/model/tasks'
import { useKeptScroll, useUi } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { SwitchRow } from '../calendar/setting-row'
import { Empty } from '../Empty'
import { Group } from '../Grouped'
import { Mark } from '../Mark'
import { CategoryPicker } from '../PlaceParts'
import { OptionGroup, ViewOptions } from '../ViewOptions'
import { NewTaskRow, TaskRow, useJustTicked } from './parts'

const TITLES: Record<TaskTime, string> = { overdue: tr('tasks.overdue'), today: tr('common.today'), soon: tr('tasks.soon'), later: tr('tasks.later'), someday: tr('common.no-date'), done: tr('inbox.done') }
const LAYOUTS = [
  { value: 'list' as const, label: <List className="size-4.5" />, title: tr('common.list') },
  { value: 'board' as const, label: <Columns className="size-4.5" />, title: tr('tasks.board') },
]

/** All tasks: as a list by when they are due, or in a column for each label. */
export function TasksView() {
  const { doc, user, filter } = useApp(), layout = useUi((u) => u.taskLayout), withDone = useUi((u) => u.tasksDone), mine = useUi((u) => u.tasksMine), just = useJustTicked()
  const version = useDocVersion(doc, { throttleMs: 150 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => liveTasks(doc), [doc, version])
  const tasks = useMemo(() => filteredTasks(doc, filter, all).filter((x) => !mine || responsibleFor(doc, x).includes(resolveWho(doc, user))), [doc, user, filter, all, mine])
  const shown = withDone ? tasks : tasks.filter((x) => !x.done || just.includes(x.id))
  // what is made while the list is narrowed down to a label or to one's own gets that, else it would be gone at once
  const labels = filter.tokens.filter((t) => t.k === 'orgCategory').map((t) => t.id)
  const add = (title: string, more: string[] = []) => createTask(doc, user, { title, who: mine ? resolveWho(doc, user) : undefined, labels: [...new Set([...labels, ...more])] })
  const searching = !!filter.query.trim() || filter.tokens.length > 0
  const head = (
    <div className="flex items-center gap-2">
      <h1 className="text-2xl font-bold tracking-tight">{tr('common.tasks')}</h1>
      <span className="mr-auto text-base text-muted-foreground tabular-nums">{number(shown.length)}</span>
      <Segmented fit label={tr('tasks.layout')} value={layout} options={LAYOUTS} onChange={(taskLayout) => useUi.getState().set({ taskLayout })} className="h-10 bg-foreground/[0.06]" />
      <ViewOptions help="tasks" changed={[mine, withDone]} onReset={() => useUi.getState().set({ tasksMine: false, tasksDone: false })}>
        <OptionGroup>
          <SwitchRow label={tr('tasks.only-mine')} checked={mine} onChange={(tasksMine) => useUi.getState().set({ tasksMine })} />
          <SwitchRow label={tr('tasks.show-done')} checked={withDone} onChange={(tasksDone) => useUi.getState().set({ tasksDone })} />
        </OptionGroup>
      </ViewOptions>
    </div>
  )
  const nothing = !shown.length && <Empty icon={Checklist} className="py-12" title={searching ? tr('tasks.no-results') : all.length ? tr('tasks.all-done') : tr('tasks.empty')} />
  return <div className="absolute inset-0 bg-(--ground)">{layout === 'board' ? <Board tasks={shown} add={add} head={head} only={labels} /> : <Listed tasks={shown} add={add} head={head} nothing={nothing} />}</div>
}

/** Sorted and placed as if those ticked off a moment ago were still open: they stay where they are. */
const asOpen = (x: TaskInfo, just: string[]) => (x.done && just.includes(x.id) ? { ...x, done: '' } : x)
const inOrder = (tasks: TaskInfo[], just: string[]) => [...tasks].sort((a, b) => byDue(asOpen(a, just), asOpen(b, just)))

const pad = 'pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pl-[calc(var(--pane-l)+var(--edge-l))]'

/** By when they are due; steps stand below their task. */
function Listed({ tasks, add, head, nothing }: { tasks: TaskInfo[]; add: (title: string) => void; head: ReactNode; nothing: ReactNode }) {
  const { doc } = useApp(), just = useJustTicked(), box = useRef<HTMLDivElement>(null)
  useKeptScroll(box, 'taskScroll')
  const there = new Map(tasks.map((x) => [x.id, x])), by = new Map<TaskTime, TaskInfo[]>()
  for (const x of inOrder(ownTasks(doc, tasks), just)) {
    const time = timeOf(asOpen(x, just))
    by.set(time, [...(by.get(time) ?? []), x])
  }
  const steps = (up: TaskInfo) => subTasks(doc, up.id).flatMap((x) => there.get(x.id) ?? [])
  return (
    <div ref={box} className={cn('h-full overflow-y-auto overscroll-contain pb-[calc(var(--edge-b)+5rem)] transition-[padding] duration-200', pad)}>
      <div className="mx-auto max-w-2xl">
        <div className="mb-3 px-4">{head}</div>
        <Group>
          <NewTaskRow onAdd={add} />
        </Group>
        {nothing}
        {TASK_TIMES.map((time) => {
          const list = by.get(time)
          return (
            list && (
              <Group key={time} title={<span className={cn(time === 'overdue' && 'text-red-600 dark:text-red-400')}>{TITLES[time]}</span>}>
                {list.map((x) => (
                  <div key={x.id}>
                    <TaskRow task={x} steps={steps} main />
                  </div>
                ))}
              </Group>
            )
          )
        })}
      </div>
    </div>
  )
}

/** What is dragged: which task, out of which column. */
type Held = { id: string; from: string }

/** A column for each label, and one for those without. A task with several labels stands in the column of each. */
function Board({ tasks, add, head, only }: { tasks: TaskInfo[]; add: (title: string, labels?: string[]) => void; head: ReactNode; /** labels that are searched for */ only: string[] }) {
  const { doc, user } = useApp(), just = useJustTicked(), [held, setHeld] = useState<Held | null>(null), [over, setOver] = useState<string | null>(null)
  const of = new Map(tasks.map((x) => [x.id, labelsOfTask(doc, x.t)])), own = new Set(ownTasks(doc, tasks).map((x) => x.id))
  // a step has a card of its own only where it has a label of its own
  const cards = inOrder(tasks.filter((x) => own.has(x.id) || of.get(x.id)!.length), just)
  const labels = labelsFor(doc, 'task').filter((c) => !only.length || only.includes(c.id))
  const known = new Set(labels.map((c) => c.id))
  // a label that is no longer for tasks still has its column while a task has it
  const more = new Map([...of.values()].flat().filter((c) => !known.has(c.id) && !only.length).map((c) => [c.id, c as OrgCategory]))
  const loose = cards.filter((x) => !of.get(x.id)!.length)
  const columns: { id: string; label: ReactNode; list: TaskInfo[] }[] = [
    ...(only.length ? [] : [{ id: '', label: tr('placesImport.no-category'), list: loose }]),
    ...[...labels, ...more.values()].map((c) => ({ id: c.id, label: <><Mark mark={c.mark} className="text-base leading-none" /><span className="truncate">{c.label}</span></>, list: cards.filter((x) => of.get(x.id)!.some((l) => l.id === c.id)) })),
  ]
  const drop = (to: string) => {
    if (held) moveTaskLabel(doc, user, getThing(doc, held.id)!, held.from, to)
    setHeld(null)
    setOver(null)
  }
  return (
    <div className={cn('flex h-full flex-col transition-[padding] duration-200', pad, 'pr-0 pl-0')}>
      <div className="mb-3 pr-[calc(var(--pane-r)+var(--edge-r)+0.25rem)] pl-[calc(var(--pane-l)+var(--edge-l)+0.25rem)]">{head}</div>
      <div data-board className="flex min-h-0 flex-1 snap-x snap-proximity items-start gap-3 overflow-x-auto overscroll-x-contain scroll-px-4 pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+4.5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        {columns.map((c) => (
          <section
            key={c.id}
            data-column={c.id}
            className={cn('flex max-h-full w-[min(19rem,82vw)] shrink-0 snap-start flex-col rounded-2xl bg-foreground/[0.04] transition-shadow', held && over === c.id && held.from !== c.id && 'ring-2 ring-primary')}
            onDragOver={(e) => held && (e.preventDefault(), (e.dataTransfer.dropEffect = 'move'), setOver(c.id))}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver((o) => (o === c.id ? null : o))}
            onDrop={(e) => held && (e.preventDefault(), drop(c.id))}
          >
            <h2 className="flex shrink-0 items-center gap-2 px-3.5 pt-3 pb-2 text-sm font-semibold">
              {typeof c.label === 'string' ? <span className="truncate text-muted-foreground">{c.label}</span> : c.label}
              <span className="ml-auto font-normal text-muted-foreground tabular-nums">{number(c.list.length)}</span>
            </h2>
            <div className="grid min-h-0 grid-cols-1 gap-2 overflow-y-auto overscroll-y-contain px-2 pb-2">
              {c.list.map((x) => (
                <Card key={x.id} task={x} held={held?.id === x.id} onDrag={(e) => (e ? (e.dataTransfer.setData('text/plain', x.title), (e.dataTransfer.effectAllowed = 'move'), setHeld({ id: x.id, from: c.id })) : (setHeld(null), setOver(null)))} />
              ))}
            </div>
            <div className="shrink-0 pr-2 pb-1 pl-0.5">
              <NewTaskRow onAdd={(title) => add(title, c.id ? [c.id] : [])} />
            </div>
          </section>
        ))}
        {!only.length && (
          <CategoryPicker use="task" exclude={columns.map((c) => c.id)} onPick={() => {}} className="flex h-11 shrink-0 snap-start items-center gap-2 rounded-2xl bg-foreground/[0.04] px-4 text-sm font-medium whitespace-nowrap text-primary hover:bg-foreground/[0.08]">
            <Plus className="size-4.5" /> {tr('common.category-add')}
          </CategoryPicker>
        )}
      </div>
    </div>
  )
}

/** One task on the board. Dragged with the mouse, or held for a moment with the finger. */
function Card({ task, held, onDrag }: { task: TaskInfo; held: boolean; onDrag: (e: DragEvent<HTMLDivElement> | null) => void }) {
  return (
    <div draggable className={cn('overflow-hidden rounded-xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10', held && 'opacity-40')} onDragStart={onDrag} onDragEnd={() => onDrag(null)}>
      <TaskRow task={task} labels={false} main />
    </div>
  )
}
