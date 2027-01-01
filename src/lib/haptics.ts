import { WebHaptics } from 'web-haptics'

/*
 * What the phone lets one feel. `trigger` takes one of the library's presets ('light', 'medium', 'success' …) or a pattern of
 * one's own, like [{ duration: 20, intensity: 0.8 }, { delay: 60, duration: 30 }].
 *
 * Only where the browser can vibrate, which is Android. Safari can not. The library has a way around that, a click on a hidden
 * switch, but since iOS 18.4 that needs a real tap just before, and since 26.5 the switch itself has to be tapped. While a
 * finger lies still there is neither, and the click would only reach whoever listens for clicks on the page, such as the menu
 * that has just opened.
 */

let haptics: WebHaptics | undefined

/** A long press has opened a menu, or taken hold of a day in the calendar. */
export function feelMenu() {
  if (WebHaptics.isSupported) void (haptics ??= new WebHaptics()).trigger('medium')
}
