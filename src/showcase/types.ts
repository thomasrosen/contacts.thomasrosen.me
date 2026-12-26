/** What the page about the components reads from the code (scripts/scan.ts), so it is always what the code says. */

export type Prop = { name: string; type: string; optional: boolean; doc?: string; /** what it can be, if that can be counted */ values?: (string | boolean)[]; /** when it is left out */ initial?: string }
export type Component = {
  /** "Button" */
  name: string
  /** "src/components/ui/button.tsx" */
  file: string
  line: number
  doc?: string
  props: Prop[]
  /** the files it is used in, and how often */
  uses: { file: string; count: number }[]
  /** the app shows it somewhere */
  used: boolean
  /** something in its file moves */
  moves: boolean
}
export type IconUse = { name: string; count: number; files: string[] }
export type TextUse = { /** the class: "text-sm" */ size: string; count: number; weights: Record<string, number>; files: string[] }
export type MotionUse = { /** the class, or the name of the keyframes */ name: string; css?: string; count: number; files: string[] }
export type Scan = { components: Component[]; icons: IconUse[]; texts: TextUse[]; motions: MotionUse[] }
