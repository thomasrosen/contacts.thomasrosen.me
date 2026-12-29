import { locale } from '@/i18n'

const fmt = (n: number, d: number) => n.toLocaleString(locale, { maximumFractionDigits: d })

/** 1234567 → „1,2 MB“ */
export const fmtBytes = (n: number) => (n >= 1e12 ? `${fmt(n / 1e12, 1)} TB` : n >= 1e9 ? `${fmt(n / 1e9, 1)} GB` : n >= 1e6 ? `${fmt(n / 1e6, n < 1e7 ? 1 : 0)} MB` : `${fmt(n > 0 ? Math.max(1, n / 1e3) : 0, 0)} KB`)
