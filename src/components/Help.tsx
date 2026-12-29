import { parser, Table } from '@lezer/markdown'
import { useMemo, type ReactNode } from 'react'
import { ChevronRight, CircleHelp, Code, FileText, Files, HardDrive, Search, Users, type IconType } from '@/components/icons'
import { useApp } from '@/context'
import { HELP_GROUPS, helpAll, helpOf, type Help, type HelpGroup } from '@/help'
import { tr } from '@/i18n'
import { Group } from './Grouped'
import { IconButton } from './IconButton'
import { ListRow, RowText } from './ListRow'
import { PageTop } from './PageTop'

/*
 * The help in the app: small documents (src/help) that are only read here. They open like everything
 * else: big, or next to the photo, file or drawing one is looking at.
 */

export const HELP_TITLES: Record<HelpGroup, string> = { basics: tr('help.group-basics'), search: tr('help.group-search'), files: tr('help.group-files'), formats: tr('help.group-formats'), connect: tr('help.group-connect') }
const ICONS: Record<HelpGroup, IconType> = { basics: Users, search: Search, files: Files, formats: Code, connect: HardDrive }

/** Opens a document of the help, from where it is needed. `onOpen`: closes the window it stands in. */
export function HelpButton({ id, size, onOpen }: { id: string; size?: 'sm' | 'default'; onOpen?: () => void }) {
  const { select } = useApp()
  return (
    <IconButton title={tr('help.about', { title: helpOf(id)?.title })} size={size} onClick={() => (onOpen?.(), select({ kind: 'help', id }))}>
      <CircleHelp className="size-5" />
    </IconButton>
  )
}

/** One document in a list. */
export function HelpRow({ help, onOpen }: { help: Help; onOpen?: () => void }) {
  const { select } = useApp(), Icon = ICONS[help.group]
  return (
    <ListRow
      onClick={() => {
        select({ kind: 'help', id: help.id })
        onOpen?.()
      }}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-4.5" />
      </span>
      <RowText wrap title={help.title} sub={<span className="whitespace-normal">{help.about}</span>} />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </ListRow>
  )
}

/** The page of a document, or of all of them (without `id`). */
export function HelpPage({ id }: { id: string }) {
  const { select } = useApp(), help = helpOf(id)
  if (!help)
    return (
      <div className="pb-8">
        <PageTop icon={CircleHelp} title={tr('help.title')} />
        {HELP_GROUPS.map((g) => (
          <Group key={g} title={HELP_TITLES[g]}>
            {helpAll().filter((h) => h.group === g).map((h) => <HelpRow key={h.id} help={h} />)}
          </Group>
        ))}
      </div>
    )
  return (
    <div className="pb-8" data-help={id}>
      <PageTop icon={ICONS[help.group]} kind={HELP_TITLES[help.group]} title={help.title} />
      <article className="mx-3 mb-4 rounded-2xl bg-background px-4 py-1 text-base leading-relaxed shadow-xs ring-1 ring-black/5 select-text sm:px-6 sm:py-2 dark:ring-white/10">
        <HelpText text={help.text} />
      </article>
      <Group title={help.see.length ? tr('help.see') : undefined}>
        {help.see.map((x) => helpOf(x)).filter((h) => !!h).map((h) => <HelpRow key={h.id} help={h} />)}
        <ListRow onClick={() => select({ kind: 'help', id: '' })}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <FileText className="size-4.5" />
          </span>
          <RowText title={tr('help.all')} />
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </ListRow>
      </Group>
    </div>
  )
}

const markdown = parser.configure(Table)
type Node = ReturnType<typeof markdown.parse>['topNode']
const childrenOf = (n: Node) => {
  const out: Node[] = []
  for (let c = n.firstChild; c; c = c.nextSibling) out.push(c)
  return out
}
const code = 'rounded-md bg-muted px-1 py-0.5 font-mono text-sm wrap-anywhere'

/** Markdown with headings, lists, tables and code; `[words](help:id)` leads to another document. */
export function HelpText({ text }: { text: string }) {
  const { select } = useApp()
  return useMemo(() => {
    /** what stands in a line */
    const words = (n: Node): ReactNode[] => {
      const out: ReactNode[] = []
      let at = n.from
      const put = (to: number) => to > at && out.push(text.slice(at, to))
      for (const c of childrenOf(n)) {
        put(c.from)
        at = c.to
        const key = c.from
        if (c.name === 'StrongEmphasis') out.push(<strong key={key} className="font-semibold">{words(c)}</strong>)
        else if (c.name === 'Emphasis') out.push(<em key={key}>{words(c)}</em>)
        else if (c.name === 'InlineCode') out.push(<code key={key} className={code}>{text.slice(c.firstChild!.to, c.lastChild!.from)}</code>)
        else if (c.name === 'Link') {
          const [open, close] = c.getChildren('LinkMark'), url = c.getChild('URL'), to = url ? text.slice(url.from, url.to) : ''
          const said = text.slice(open.to, close.from)
          out.push(to.startsWith('help:') ? <button key={key} type="button" className="text-link" onClick={() => select({ kind: 'help', id: to.slice(5) })}>{said}</button> : <a key={key} className="text-link" href={to} target="_blank" rel="noreferrer">{said}</a>)
        } else if (c.name === 'Escape') out.push(text.slice(c.from + 1, c.to))
        else if (!c.name.endsWith('Mark')) out.push(...words(c))
      }
      put(n.to)
      // the spaces around what stands in a cell or line
      if (typeof out[0] === 'string') out[0] = out[0].trimStart()
      return out
    }
    const block = (n: Node): ReactNode => {
      const key = n.from
      if (n.name === 'ATXHeading2') return <h3 key={key} className="mt-6 mb-1.5 text-lg font-semibold">{words(n)}</h3>
      if (n.name.startsWith('ATXHeading')) return <h4 key={key} className="mt-4 mb-1 font-semibold">{words(n)}</h4>
      if (n.name === 'BulletList' || n.name === 'OrderedList') {
        const List = n.name === 'BulletList' ? 'ul' : 'ol'
        return <List key={key} className={List === 'ul' ? 'my-3 list-disc space-y-1.5 pl-5' : 'my-3 list-decimal space-y-1.5 pl-5'}>{n.getChildren('ListItem').map((x) => <li key={x.from}>{childrenOf(x).filter((c) => c.name !== 'ListMark').map((c) => (c.name === 'Paragraph' ? <span key={c.from}>{words(c)}</span> : block(c)))}</li>)}</List>
      }
      if (n.name === 'FencedCode') return <pre key={key} className="my-3 overflow-x-auto rounded-xl bg-muted p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">{n.getChildren('CodeText').map((c) => text.slice(c.from, c.to)).join('')}</pre>
      if (n.name === 'Table')
        return (
          <div key={key} className="my-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>{n.getChild('TableHeader')!.getChildren('TableCell').map((c) => <th key={c.from} className="py-1.5 pr-4 font-medium">{words(c)}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-border/70 border-t border-border/70">
                {n.getChildren('TableRow').map((r) => <tr key={r.from}>{r.getChildren('TableCell').map((c) => <td key={c.from} className="py-2 pr-4 align-top">{words(c)}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        )
      return <p key={key} className="my-3">{words(n)}</p>
    }
    return childrenOf(markdown.parse(text).topNode).map(block)
  }, [text, select])
}
