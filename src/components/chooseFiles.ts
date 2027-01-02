/** Held until something is chosen: Safari clears away a field that is not in the page while its picker is still open, and what is chosen then never arrives. */
let open: HTMLInputElement | undefined

/** Opens the system's picker; nothing when it is closed without choosing. On an iPhone only right in a tap. */
export function chooseFiles({ accept = '', many = true }: { accept?: string; many?: boolean } = {}): Promise<File[]> {
  return new Promise((done) => {
    const input = (open = document.createElement('input'))
    const end = (files: File[]) => {
      if (open === input) open = undefined
      done(files)
    }
    input.type = 'file'
    input.multiple = many
    input.accept = accept
    input.onchange = () => end([...(input.files ?? [])])
    input.oncancel = () => end([])
    input.click()
  })
}
