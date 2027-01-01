import { create } from 'zustand'

/** The text somebody writes in right now; the page around it shows "Fertig" and the signs of Markdown. */
type Writing = { id: string; /** a table has no signs */ raw: boolean; done: () => void; /** all signs are shown while writing */ signs: boolean; /** the text whose help is open: it takes the cursor, but the writing goes on after it */ reading: string }
export const useWriting = create<Writing>(() => ({ id: '', raw: false, done: () => {}, signs: false, reading: '' }))
export const toggleSigns = () => useWriting.setState((s) => ({ signs: !s.signs }))

/** The recipe or instructions that are shown as Markdown, to look at and write in like any other text. */
export const useAsMarkdown = create<{ id: string }>(() => ({ id: '' }))

/** The text that is opened to write in it at once, not only to read it. */
export const useToWrite = create<{ id: string }>(() => ({ id: '' }))
