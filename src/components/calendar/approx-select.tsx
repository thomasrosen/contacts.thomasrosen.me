import { ApproxMenu } from './approx-menu'
import { APPROX_STEPS, approxShort, approxString, approxText, parseApprox, sameSpan, spanText, type Span } from './lib/approx'
import { useI18n } from './lib/i18n'

/**
 * How exact a date or time is, from an hour to a hundred years, earlier and later on their own. The value is
 * kept as "+2h/-1h". `timeless`: of a day alone, so without hours.
 */
export function ApproxSelect({ value, onChange, timeless, end, color, className }: { value?: string; onChange: (value: string | undefined) => void; timeless?: boolean; end?: boolean; color?: string; className?: string }) {
  const i18n = useI18n(), { t } = i18n
  const a = parseApprox(value)
  const spans = timeless ? APPROX_STEPS.filter((s) => s.unit !== 'h') : APPROX_STEPS
  const at = (s?: Span) => spans.findIndex((x) => sameSpan(x, s)) + 1
  return (
    <ApproxMenu
      label={t.event.approx}
      before={at(a.before)}
      after={at(a.after)}
      steps={spans.map((s, i) => ({ value: i + 1, label: spanText(s, i18n), apart: i > 0 && spans[i - 1].unit !== s.unit }))}
      onChange={(before, after) => onChange(approxString({ before: spans[before - 1], after: spans[after - 1] }) || undefined)}
      end={end}
      color={color}
      short={approxShort(value, i18n)}
      hint={approxText(value, i18n) || undefined}
      texts={{ exact: t.event.exact, earlier: t.approx.before, later: t.approx.after }}
      className={className}
    />
  )
}
