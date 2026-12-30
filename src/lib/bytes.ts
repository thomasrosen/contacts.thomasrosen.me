import { locale } from '@/i18n'

const fmt = (n: number, d: number) => n.toLocaleString(locale, { maximumFractionDigits: d })

/** Bytes are called octets in French. */
export const unit = (u: 'KB' | 'MB' | 'GB' | 'TB') => (locale.startsWith('fr') ? `${u[0]}o` : u)
/** 1234567 → „1,2 MB“ */
export const fmtBytes = (n: number) => (n >= 1e12 ? `${fmt(n / 1e12, 1)} ${unit('TB')}` : n >= 1e9 ? `${fmt(n / 1e9, 1)} ${unit('GB')}` : n >= 1e6 ? `${fmt(n / 1e6, n < 1e7 ? 1 : 0)} ${unit('MB')}` : `${fmt(n > 0 ? Math.max(1, n / 1e3) : 0, 0)} ${unit('KB')}`)
