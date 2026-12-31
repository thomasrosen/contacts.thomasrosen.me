import { useEffect, useState } from 'react'
import { Check, ExternalLink, Loader, TriangleAlert } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tr } from '@/i18n'
import { askChatReady, chatReadyAt } from '@/model/chatReady'
import { askAt } from '@/model/door'
import type { ClaudeKeyIs } from '@/server/bookHost'
import { Group } from './Grouped'
import { RowText } from './ListRow'

/** Where Anthropic gives out keys. */
const KEYS = 'https://platform.claude.com/settings/keys'

/**
 * The key for Claude on one server (src/server/book.ts, `keyRequest`): for its super admin, who puts it in here. It
 * is never shown again, only how it ends. Nothing where there can be none, such as on a server of an older version.
 */
export function ClaudeKey({ url }: { url: string }) {
  const [is, setIs] = useState<ClaudeKeyIs>(), [ready, setReady] = useState<boolean>(), [asking, setAsking] = useState(false)
  const [key, setKey] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [n, setN] = useState(0)
  useEffect(() => {
    let on = true
    void askAt(url, '/api/ai/key').then(async (res) => res.ok && on && setIs((await res.json()) as ClaudeKeyIs), () => {})
    void chatReadyAt(url).then((r) => on && setReady(!!r))
    return () => void (on = false)
  }, [url, n])
  if (!is?.may) return null
  const save = async (key: string) => {
    setBusy(true)
    setError('')
    const res = await askAt(url, '/api/ai/key', { method: 'POST', body: JSON.stringify({ key }), headers: { 'content-type': 'application/json' } }).catch(() => undefined)
    setBusy(false)
    if (!res?.ok) return setError(tr(res?.status === 422 && ((await res.json()) as { why?: string }).why === 'wrong' ? 'claudeKey.wrong' : 'claudeKey.offline'))
    setIs((await res.json()) as ClaudeKeyIs)
    setReady(undefined)
    setKey('')
    setAsking(false)
    setN((x) => x + 1)
    void askChatReady(true)
  }
  const form = asking || !is.set
  return (
    <Group title={tr('claudeKey.title')} help="claude-key">
      {is.set && (
        <div className="flex items-center gap-2 px-3 py-2.5">
          {ready === undefined ? <Loader className="size-5 shrink-0 animate-spin text-muted-foreground" /> : ready ? <Check className="size-5 shrink-0 text-green-600 dark:text-green-400" /> : <TriangleAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />}
          <RowText wrap title={`… ${is.end}`} sub={ready === undefined ? undefined : tr(ready ? 'ai.ready' : 'claudeKey.no-answer')} />
          {!asking && (
            <>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => confirm(tr('claudeKey.remove-confirm')) && void save('')}>
                {tr('common.remove')}
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setAsking(true)}>
                {tr('claudeKey.change')}
              </Button>
            </>
          )}
        </div>
      )}
      {form && (
        // no form of its own: on the page of this computer it stands in one
        <div
          className="grid gap-2 px-3 py-2.5"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
            e.preventDefault()
            if (key.trim() && !busy) void save(key.trim())
          }}
        >
          <Input type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy} aria-label={tr('claudeKey.title')} placeholder="sk-ant-…" className="h-10 text-base" value={key} onChange={(e) => (setKey(e.target.value), setError(''))} />
          {error && (
            <p role="alert" className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
              <TriangleAlert className="mt-px size-3.5 shrink-0" /> {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <a href={KEYS} target="_blank" rel="noreferrer" className="mr-auto flex items-center gap-1 text-sm text-primary hover:underline">
              {tr('claudeKey.get')} <ExternalLink className="size-3.5" />
            </a>
            {asking && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => (setAsking(false), setKey(''), setError(''))}>
                {tr('common.cancel')}
              </Button>
            )}
            <Button type="button" disabled={busy || !key.trim()} onClick={() => void save(key.trim())}>
              {busy && <Loader className="animate-spin" />}
              {tr('common.save')}
            </Button>
          </div>
        </div>
      )}
    </Group>
  )
}
