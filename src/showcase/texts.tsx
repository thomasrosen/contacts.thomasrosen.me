import type { ReactNode } from 'react'
import guide from '../i18n/STYLE.md?raw'

/* How the texts of the app are to sound: src/i18n/STYLE.md, which knows headings, lists and tables. */

/** `code` in a line stands out. */
const inline = (text: string): ReactNode[] => text.split('`').map((t, i) => (i % 2 ? <code key={i} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{t}</code> : t))
const cells = (line: string) => line.split('|').slice(1, -1).map((c) => c.trim())

function Block({ text }: { text: string }) {
  const lines = text.split('\n')
  if (text.startsWith('## ')) return <h2 className="pt-4 text-2xl font-semibold">{text.slice(3)}</h2>
  if (text.startsWith('- ')) return <ul className="grid max-w-prose list-disc gap-2 pl-5">{lines.map((l) => <li key={l}>{inline(l.slice(2))}</li>)}</ul>
  if (text.startsWith('|')) {
    const [head, , ...rows] = lines.map(cells)
    return (
      <table className="w-full max-w-prose text-left">
        <thead className="text-xs text-muted-foreground"><tr>{head.map((c) => <th key={c} className="w-1/2 pr-4 pb-2 font-medium">{c}</th>)}</tr></thead>
        <tbody>{rows.map(([no, yes]) => <tr key={no} className="border-t align-top"><td className="py-2 pr-4 text-muted-foreground">{no}</td><td className="py-2 font-medium">{yes}</td></tr>)}</tbody>
      </table>
    )
  }
  return <p className="max-w-prose">{inline(text)}</p>
}

export const TextsPage = () => <div lang="de" className="grid gap-4">{guide.trim().split(/\n\n+/).slice(1).map((b) => <Block key={b} text={b} />)}</div>
