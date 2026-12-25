/*
 * No field of the app gets suggestions from the browser or the system (own address, passwords,
 * saved entries): what is typed here is about other people. Done in one place for every field
 * there is and will be; a field that wants them says so with an `autocomplete` of its own.
 */

const NO_TEXT = ['checkbox', 'radio', 'file', 'color', 'range', 'button', 'submit', 'hidden', 'date', 'time']

type Field = HTMLInputElement | HTMLTextAreaElement
const isField = (n: unknown): n is Field => n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement

function quiet(el: Field) {
  if (el.hasAttribute('autocomplete') && el.autocomplete !== 'off') return
  if (el instanceof HTMLInputElement && NO_TEXT.includes(el.type)) return
  const set = (name: string, value: string) => el.setAttribute(name, value)
  set('autocomplete', 'off')
  set('writingsuggestions', 'false')
  // Safari offers the contacts of the device by the words in and around a field ("Name", "Ort") and
  // doesn't care about autocomplete; it only leaves fields alone that are called a search
  if (!el.name) set('name', 'search')
  // managers of passwords
  set('data-1p-ignore', '')
  set('data-lpignore', 'true')
  set('data-bwignore', '')
  set('data-form-type', 'other')
  // names and addresses are not to be corrected; notes are
  if (el instanceof HTMLInputElement) {
    if (!el.hasAttribute('autocorrect')) set('autocorrect', 'off')
    if (!el.hasAttribute('spellcheck')) set('spellcheck', 'false')
  }
}

export function noAutofill() {
  const all = (root: ParentNode) => root.querySelectorAll<Field>('input,textarea').forEach(quiet)
  all(document)
  new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      // React takes away a name it doesn't know of whenever a field changes, so with the first letter typed
      if (type === 'attributes') {
        if (isField(target) && !target.name) quiet(target)
        continue
      }
      for (const node of addedNodes) {
        if (isField(node)) quiet(node)
        else if (node instanceof HTMLElement && node.firstElementChild) all(node)
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['name'] })
  // a field that has the focus from the start gets it before the observer is told
  addEventListener('focus', (e) => isField(e.target) && quiet(e.target), true)
}
