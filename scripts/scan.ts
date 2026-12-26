import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseAst } from 'rolldown/parseAst'
import type { Component, MotionUse, Prop, Scan, TextUse } from '../src/showcase/types.ts'

/*
 * Reads the code and says which components there are, what they can be given (the variants of
 * class-variance-authority too), where they are used, and which icons, sizes of text and animations
 * occur. The page /components/ is made from it, and tests/model/showcase.test.ts checks with it that
 * nothing is missing there.
 */

// the tree of the parser, as far as it is needed here
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any
type File = { path: string; code: string; body: Node[]; /** what is declared at the top, by name */ own: Map<string, Node>; types: Map<string, Node>; /** name here → file and name there */ from: Map<string, { file: string; name: string }>; exported: Set<string> }

const COMPONENTS = 'src/components/'
/** This page itself, and pages that only try something out: what they use is not used in the app. Their icons count. */
const SHOWCASE = /^src\/showcase\//, OUTSIDE = /^src\/(calendar-demo|scene3d)\//

function read(file: string, all: Set<string>): File {
  const code = readFileSync(file, 'utf8')
  const body: Node[] = (parseAst(code, { lang: file.endsWith('x') ? 'tsx' : 'ts' }) as Node).body
  const own = new Map<string, Node>(), types = new Map<string, Node>(), from: File['from'] = new Map(), exported = new Set<string>()
  const locate = (source: string) => {
    const base = source.startsWith('@/') ? `src/${source.slice(2)}` : source.startsWith('.') ? path.posix.join(path.posix.dirname(file), source) : ''
    return base && ['', '.tsx', '.ts'].map((end) => base + end).find((f) => all.has(f))
  }
  const declare = (d: Node, out: boolean) => {
    if (d?.type === 'FunctionDeclaration') own.set(d.id.name, d)
    else if (d?.type === 'VariableDeclaration') for (const v of d.declarations) v.id.name && own.set(v.id.name, v)
    else if (d?.type === 'TSTypeAliasDeclaration') types.set(d.id.name, d.typeAnnotation)
    else if (d?.type === 'TSInterfaceDeclaration') types.set(d.id.name, { type: 'TSTypeLiteral', members: d.body.body })
    if (out && d) for (const name of d.id ? [d.id.name] : (d.declarations ?? []).map((v: Node) => v.id.name)) exported.add(name)
  }
  for (const n of body) {
    if (n.type === 'ImportDeclaration') {
      const there = locate(n.source.value)
      if (there) for (const s of n.specifiers) from.set(s.local.name, { file: there, name: s.type === 'ImportSpecifier' ? s.imported.name : s.type === 'ImportDefaultSpecifier' ? 'default' : '*' })
    } else if (n.type === 'ExportNamedDeclaration') {
      declare(n.declaration, true)
      for (const s of n.specifiers) exported.add(s.local.name)
    } else if (n.type === 'ExportDefaultDeclaration') {
      declare(n.declaration, true)
      if (n.declaration.id) from.set('default', { file, name: n.declaration.id.name })
    } else declare(n, false)
  }
  return { path: file, code, body, own, types, from, exported }
}

/** What a comment right before `at` says. */
function commentBefore(code: string, at: number): string | undefined {
  const found = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*(?:export\s+(?:default\s+)?)?$/.exec(code.slice(Math.max(0, at - 2000), at))
  return found?.[1].replace(/^\s*\* ?/gm, '').replace(/\s+/g, ' ').trim() || undefined
}

/** The function in a declaration: itself, an arrow, or one inside memo(…). */
function functionOf(d: Node): Node | undefined {
  if (d?.type === 'FunctionDeclaration') return d
  const init = d?.init
  if (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression') return init
  if (init?.type === 'CallExpression' && ['memo', 'forwardRef'].includes(init.callee.name ?? init.callee.property?.name)) return functionOf({ init: init.arguments[0] })
}

const literal = (n: Node): string | boolean | undefined => (n?.type === 'Literal' && ['string', 'boolean'].includes(typeof n.value) ? n.value : undefined)
const keyOf = (n: Node): string => n.name ?? String(n.value)

export function scan(root: string): Scan {
  const paths = globSync('src/**/*.{ts,tsx}', { cwd: root }).map((f) => f.split(path.sep).join('/')).filter((f) => !f.endsWith('.d.ts'))
  const all = new Set(paths)
  const cwd = process.cwd()
  process.chdir(root)
  const files = new Map(paths.map((f) => [f, read(f, all)]))
  process.chdir(cwd)

  const typeNamed = (file: File, name: string): { file: File; type: Node } | undefined => {
    const here = file.types.get(name), there = file.from.get(name)
    if (here) return { file, type: here }
    const next = there && files.get(there.file)
    return next && next !== file ? typeNamed(next, there.name) : undefined
  }
  /** Every value a type can have, if they are few and known. */
  const valuesOf = (file: File, t: Node, deep = 0): (string | boolean)[] | undefined => {
    if (!t || deep > 6) return
    if (t.type === 'TSBooleanKeyword') return [false, true]
    if (t.type === 'TSLiteralType') {
      const v = literal(t.literal)
      return v === undefined ? undefined : [v]
    }
    if (t.type === 'TSUnionType') {
      const parts = t.types.filter((x: Node) => x.type !== 'TSUndefinedKeyword').map((x: Node) => valuesOf(file, x, deep + 1))
      return parts.every(Boolean) ? [...new Set(parts.flat() as (string | boolean)[])] : undefined
    }
    if (t.type === 'TSTypeReference' && t.typeName.name && !t.typeArguments) {
      const named = typeNamed(file, t.typeName.name)
      return named && valuesOf(named.file, named.type, deep + 1)
    }
  }
  /** variants of a cva(…) call */
  const variantsOf = (file: File, name: string): Prop[] => {
    const there = file.from.get(name)
    if (!file.own.has(name) && there && files.has(there.file)) return variantsOf(files.get(there.file)!, there.name)
    const config = file.own.get(name)?.init?.arguments?.[1]
    const part = (key: string): Node[] => config?.properties?.find((p: Node) => keyOf(p.key) === key)?.value.properties ?? []
    const initial = new Map(part('defaultVariants').map((p) => [keyOf(p.key), String(p.value.value)]))
    return part('variants').map((p) => {
      const values: string[] = p.value.properties.map((v: Node) => keyOf(v.key))
      return { name: keyOf(p.key), type: values.map((v) => `'${v}'`).join(' | '), optional: true, values, initial: initial.get(keyOf(p.key)) }
    })
  }
  const propsOf = (file: File, t: Node, deep = 0): Prop[] => {
    if (!t || deep > 4) return []
    if (t.type === 'TSIntersectionType') return t.types.flatMap((x: Node) => propsOf(file, x, deep + 1))
    if (t.type === 'TSTypeLiteral')
      return t.members
        .filter((m: Node) => m.type === 'TSPropertySignature' || m.type === 'TSMethodSignature')
        .map((m: Node): Prop => {
          const type = m.typeAnnotation?.typeAnnotation
          return { name: keyOf(m.key), type: type ? file.code.slice(type.start, type.end).replace(/\s+/g, ' ') : 'function', optional: !!m.optional, doc: commentBefore(file.code, m.start), values: valuesOf(file, type) }
        })
    if (t.type === 'TSTypeReference') {
      const name = t.typeName.name, arg = t.typeArguments?.params?.[0]
      if (name === 'VariantProps' && arg?.type === 'TSTypeQuery') return variantsOf(file, arg.exprName.name)
      const named = name && typeNamed(file, name)
      if (named) return propsOf(named.file, named.type, deep + 1)
    }
    return []
  }

  // ---- components
  const components = new Map<string, Component>()
  for (const file of files.values()) {
    if (!file.path.startsWith(COMPONENTS) || !file.path.endsWith('.tsx') || file.path === `${COMPONENTS}icon.tsx`) continue
    for (const name of file.exported) {
      const declared = file.own.get(name), fn = /^[A-Z]/.test(name) ? functionOf(declared) : undefined
      if (!fn) continue
      const at = fn.params[0], pattern = at?.type === 'AssignmentPattern' ? at.left : at
      const props = new Map(propsOf(file, pattern?.typeAnnotation?.typeAnnotation).map((p) => [p.name, p]))
      // what stands behind the "=" where the props are taken apart
      for (const p of pattern?.type === 'ObjectPattern' ? pattern.properties : []) {
        const prop = p.type === 'Property' && p.value.type === 'AssignmentPattern' ? props.get(keyOf(p.key)) : undefined
        if (prop) prop.initial ??= file.code.slice(p.value.right.start, p.value.right.end).replace(/^['"](.*)['"]$/, '$1')
      }
      const before = declared.type === 'VariableDeclarator' ? file.code.lastIndexOf('const', declared.start) : declared.start
      components.set(`${file.path}#${name}`, { name, file: file.path, line: file.code.slice(0, before).split('\n').length, doc: commentBefore(file.code, before), props: [...props.values()], uses: [], used: false, moves: /animate-|cal-(?:pop|breathe)|Motion/.test(file.code) })
    }
  }

  // ---- where they, the icons and the sizes of text are used
  const ICONS = `${COMPONENTS}icons.ts`
  const icons = new Map([...files.get(ICONS)!.exported].filter((n) => files.get(ICONS)!.own.has(n)).map((name) => [name, { name, count: 0, files: [] as string[] }]))
  const texts = new Map<string, TextUse>(), motions = new Map<string, MotionUse>()
  for (const css of globSync('src/**/*.css', { cwd: root })) {
    const code = readFileSync(path.join(root, css), 'utf8')
    for (const m of code.matchAll(/@keyframes ([\w-]+)/g)) motions.set(m[1], { name: m[1], css: code.slice(0, m.index).split('\n').length + ':' + css, count: 0, files: [css] })
  }
  const add = <T extends { count: number; files: string[] }>(to: Map<string, T>, key: string, make: T, file: string, n = 1) => {
    const x = to.get(key) ?? make
    if (!to.has(key)) to.set(key, x)
    x.count += n
    if (!x.files.includes(file)) x.files.push(file)
    return x
  }
  for (const file of files.values()) {
    if (SHOWCASE.test(file.path)) continue
    const outside = OUTSIDE.test(file.path)
    const count = (name: string) => file.code.match(new RegExp(`<${name}(?=[\\s/>])`, 'g'))?.length ?? 0
    const at = (there: string, name: string) => components.get(`${there}#${name === 'default' ? (files.get(there)?.from.get('default')?.name ?? '') : name}`)
    for (const [local, { file: there, name }] of file.from) {
      if (there === ICONS && icons.has(name)) add(icons, name, icons.get(name)!, file.path, Math.max(1, (file.code.match(new RegExp(`\\b${local}\\b`, 'g'))?.length ?? 2) - 1))
      const n = outside ? 0 : count(local)
      if (n) at(there, name)?.uses.push({ file: file.path, count: n })
    }
    if (outside) continue
    for (const name of file.own.keys()) {
      const n = count(name)
      if (n) at(file.path, name)?.uses.push({ file: file.path, count: n })
    }
    // loaded when needed: lazy(() => import('…'))
    for (const m of file.code.matchAll(/import\('((?:@|\.)[^']+)'\)(?:\.then\(\((?:\w+)\) => \(\{ default: \w+\.(\w+))?/g)) {
      const there = `${m[1].startsWith('@') ? `src/${m[1].slice(2)}` : path.posix.join(path.posix.dirname(file.path), m[1])}.tsx`
      if (files.has(there)) at(there, m[2] ?? 'default')?.uses.push({ file: file.path, count: 1 })
    }
    for (const [quoted] of file.code.matchAll(/(['"`])(?:(?!\1)[^\\\n]|\\.)*\1/g)) {
      const weight = /(?<![\w-:])font-(light|normal|medium|semibold|bold)\b/.exec(quoted)?.[1] ?? 'normal'
      for (const [, size] of quoted.matchAll(/(?<![\w-])(text-(?:\dxs|xs|sm|base|lg|xl|\dxl|\[[\d.]+(?:px|r?em|cqw)\]))(?![\w-])/g)) {
        const x = add(texts, size, { size, count: 0, weights: {}, files: [] }, file.path)
        x.weights[weight] = (x.weights[weight] ?? 0) + 1
      }
      for (const [, name] of quoted.matchAll(/(?<![\w-])(animate-(?!in\b|out\b|none\b)[\w-]+|cal-(?:pop|in|rise|slide|fade)[\w-]*)/g)) add(motions, name, { name, count: 0, files: [] }, file.path)
      if (/\banimate-in\b/.test(quoted)) {
        const name = ['animate-in', ...new Set([...quoted.matchAll(/(?<![\w-])((?:fade-in|zoom-in|slide-in-from)-[\w-]+)/g)].map((m) => m[1]))].join(' ')
        add(motions, name, { name, count: 0, files: [] }, file.path)
      }
    }
  }
  // ---- what the app reaches at all: parts of a page that only tries something out are not in it
  const reached = new Set<string>()
  const reach = (at: string) => {
    const file = files.get(at)
    if (!file || reached.has(at)) return
    reached.add(at)
    for (const x of file.from.values()) reach(x.file)
    for (const m of file.code.matchAll(/import\('((?:@|\.)[^']+)'\)/g)) {
      const base = m[1].startsWith('@') ? `src/${m[1].slice(2)}` : path.posix.join(path.posix.dirname(at), m[1])
      for (const end of ['', '.tsx', '.ts']) reach(base + end)
    }
  }
  reach('src/main.tsx')
  for (const c of components.values()) {
    c.uses = c.uses.filter((u) => reached.has(u.file))
    c.used = reached.has(c.file) && c.uses.length > 0
  }

  const byUse = (a: { count: number; }, b: { count: number }) => b.count - a.count
  return { components: [...components.values()], icons: [...icons.values()], texts: [...texts.values()].sort(byUse), motions: [...motions.values()] }
}
