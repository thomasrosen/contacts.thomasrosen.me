import { useSyncExternalStore } from 'react'
import { hasKeys, onKeys } from './seen'

/**
 * Room that floating menus and popovers keep from the screen edges: the iPhone's notch/status bar
 * and home indicator (safe area) plus a small margin, so nothing opens where it can't be tapped.
 * Measured from the CSS env() values once per viewport size.
 */
const MARGIN = 8
/** Right under the status bar a finger still hits that: what is at the top there must be easy to tap. */
const BELOW_BAR = 20
let cached: { key: string; value: { top: number; right: number; bottom: number; left: number } } | null = null

/** The same while a screen keyboard is open: it covers the home indicator, so below only the margin is kept. */
export function useCollisionPadding() {
  const keys = useSyncExternalStore(onKeys, hasKeys, () => false), room = safeCollisionPadding()
  return keys && typeof room === 'object' ? { ...room, bottom: MARGIN } : room
}

function safeCollisionPadding() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) return MARGIN
  const key = `${window.innerWidth}x${window.innerHeight}`
  if (cached?.key === key) return cached.value
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
  document.body.appendChild(probe)
  const s = getComputedStyle(probe)
  const px = (v: string) => (parseFloat(v) || 0) + MARGIN
  const value = { top: parseFloat(s.paddingTop) > 0 ? parseFloat(s.paddingTop) + BELOW_BAR : MARGIN, right: px(s.paddingRight), bottom: px(s.paddingBottom), left: px(s.paddingLeft) }
  probe.remove()
  cached = { key, value }
  return value
}
