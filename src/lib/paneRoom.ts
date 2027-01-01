/**
 * Desktop: how much of a view lies under the small card, at its left and at its right, in px (`--pane-l` and
 * `--pane-r`, set in App.tsx). In the small card itself, on a phone and without one it is nothing.
 */
export function paneRoom(el: Element | null | undefined) {
  const css = el ? getComputedStyle(el) : null, px = (name: string) => parseFloat(css?.getPropertyValue(name) ?? '') || 0
  return { left: px('--pane-l'), right: px('--pane-r') }
}

/**
 * How much larger a drawing gets when what it stands in was `was` wide and is `now` wide. Only when the small card
 * becomes the big view or the other way round: there and back again it is as before.
 */
export function growth(was: number, now: number) {
  const ratio = now / was
  return was > 50 && now > 50 && Math.abs(Math.log(ratio)) > Math.log(1.5) && matchMedia('(min-width: 1024px)').matches ? Math.sqrt(ratio) : 1
}
