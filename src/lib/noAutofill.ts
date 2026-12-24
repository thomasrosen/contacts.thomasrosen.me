/*
 * No field of the app gets suggestions from the browser or the system (own address, passwords,
 * saved entries): what is typed here is about other people. Done in one place for every field
 * there is and will be; a field that wants them says so with an `autocomplete` of its own.
 */

const NO_TEXT = ['checkbox', 'radio', 'file', 'color', 'range', 'button', 'submit', 'hidden', 'date', 'time']

function quiet(el: HTMLInputElement | HTMLTextAreaElement) {
  if (el.hasAttribute('autocomplete') && el.autocomplete !== 'off') return
  if (el instanceof HTMLInputElement && NO_TEXT.includes(el.type)) return
  const set = (name: string, value: string) => el.setAttribute(name, value)
  set('autocomplete', 'off')
  set('writingsuggestions', 'false')
  // Safari guesses by the words around a field and doesn't care about autocomplete, except in searches
  if (!el.name && !el.id) set('name', 'search')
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
  const all = (root: ParentNode) => root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea').forEach(quiet)
  all(document)
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes) {
        if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) quiet(node)
        else if (node instanceof HTMLElement && node.firstElementChild) all(node)
      }
  }).observe(document.documentElement, { childList: true, subtree: true })
}
