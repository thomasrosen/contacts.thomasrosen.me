import { useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { Link } from '@/components/icons'
import type { EventInfo } from '@/model/events'
import { getThing } from '@/model/ops'
import { createTask, dueText, linkTaskEvent, liveTasks, ownTasks, searchTasks, subTasks, tasksOfEvent, tasksOfPerson, unlinkTaskEvent, byDue } from '@/model/tasks'
import { Group, RemoveButton, useReadOnly } from '../Grouped'
import { IconButton } from '../IconButton'
import { PickExisting } from '../PickExisting'
import { NewTaskRow, TaskCircle, TaskRow, useJustTicked } from './parts'

/** What is to be done for an event: its tasks, a new one, or one that is there already. `children`: what else can be added to it; the card then goes without a title. */
export function TasksGroup({ event, children }: { event: EventInfo; children?: ReactNode }) {
  const { doc, user } = useApp(), [linking, setLinking] = useState(false)
  const tasks = tasksOfEvent(doc, event.id), there = new Set(tasks.map((x) => x.id))
  return (
    <Group help="tasks" title={children ? undefined : tr('common.tasks')}>
      {ownTasks(doc, tasks).map((x) => (
        <div key={x.id}>
          <TaskRow task={x} steps={(up) => subTasks(doc, up.id)} end={there.has(x.id) && <span className="py-1 opacity-60 hover:opacity-100"><RemoveButton title={tr('tasks.unlink-event', { title: event.title })} onClick={() => unlinkTaskEvent(doc, user, x.t, event.id)} /></span>} />
        </div>
      ))}
      {linking ? (
        <PickExisting
          placeholder={tr('tasks.search')}
          empty={tr('tasks.none-fitting')}
          find={(q) => searchTasks(doc, liveTasks(doc).filter((x) => !there.has(x.id)).sort(byDue), q).map((x) => ({ id: x.id, title: x.title, sub: dueText(x), icon: <TaskCircle done={!!x.done} /> }))}
          onPick={(id) => linkTaskEvent(doc, user, getThing(doc, id)!, event.id)}
          onNew={(title) => createTask(doc, user, { title, event: event.id })}
          onDone={() => setLinking(false)}
        />
      ) : (
        <NewTaskRow
          onAdd={(title) => createTask(doc, user, { title, event: event.id })}
          end={
            <IconButton title={tr('tasks.sub-link')} onClick={() => setLinking(true)}>
              <Link className="size-4.5" />
            </IconButton>
          }
        />
      )}
      {children}
    </Group>
  )
}

/** What a person is responsible for and is still open; to edit, also a new one for them. */
export function PersonTasks({ id }: { id: string }) {
  const { doc, user } = useApp(), just = useJustTicked(), read = useReadOnly()
  const tasks = tasksOfPerson(doc, id).filter((x) => !x.done || just.includes(x.id)), there = new Set(tasks.map((x) => x.id))
  if (read && !tasks.length) return null
  return (
    <Group help="tasks" title={tr('common.tasks')}>
      {ownTasks(doc, tasks).map((x) => (
        <div key={x.id}>
          <TaskRow task={x} steps={(up) => subTasks(doc, up.id).filter((s) => there.has(s.id))} main />
        </div>
      ))}
      {!read && <NewTaskRow onAdd={(title) => createTask(doc, user, { title, who: id })} />}
    </Group>
  )
}
