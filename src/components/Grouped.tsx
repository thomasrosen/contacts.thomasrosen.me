import { tr } from '@/i18n'
import { Minus, Plus } from '@/components/icons'
import { createContext, useContext, type ReactNode } from 'react'
import { HelpButton } from './Help'

/** Apple's system green (light/dark), for every add and confirm button. */
export const appleGreen = 'bg-[#34C759] text-white hover:bg-[#2DB14F] dark:bg-[#30D158] dark:hover:bg-[#2BBD4F]'

/** Look of a text field inside a card while it is edited: filled, without a border (see DateInput). */
export const fieldBox = 'rounded-md bg-muted/60'

/**
 * A page that is only looked at: whatever adds, removes or edits inside it is not there, rows show
 * what is filled in. „Bearbeiten“ turns it off (ThingEditor).
 */
export const ReadOnly = createContext(false)
export const useReadOnly = () => useContext(ReadOnly)

/** Inset grouped card, like iOS Settings/Contacts. */
export function Group({ title, action, help, field, bare, children }: { title?: ReactNode; /** between the title and the card */ field?: ReactNode; /** what is in it are cards of their own */ bare?: boolean; /** small, at the right of the title */ action?: ReactNode; /** the document that explains it; a page that is only looked at goes without */ help?: string; children: ReactNode }) {
  const read = useReadOnly()
  return (
    <section className="mx-3 mb-4">
      {title && (
        <div className="mb-1 flex items-center justify-between gap-3 px-3">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
          {action}
          {help && !read && <HelpButton id={help} size="sm" className={action ? '-ml-1' : undefined} />}
        </div>
      )}
      {field}
      <div className={bare ? 'grid gap-3.5' : 'divide-y overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 [&>*]:border-border/70'}>{children}</div>
    </section>
  )
}

export const addRowClass = 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50'
export const AddRowContent = ({ label }: { label: ReactNode }) => (
  <>
    <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${appleGreen}`}>
      <Plus className="size-3.5" bold />
    </span>
    {label}
  </>
)
/** ariaLabel: what screen readers hear when the visible label leans on the plus icon */
export function AddRow({ label, ariaLabel, onClick }: { label: ReactNode; ariaLabel?: string; onClick: () => void }) {
  if (useReadOnly()) return null
  return (
    <button className={addRowClass} aria-label={ariaLabel} onClick={onClick}>
      <AddRowContent label={label} />
    </button>
  )
}

export function RemoveButton({ onClick, title = tr('common.remove') }: { onClick: () => void; title?: string }) {
  if (useReadOnly()) return null
  return (
    <button className="mt-1.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600" title={title} onClick={onClick}>
      <Minus className="size-3.5" bold />
    </button>
  )
}
