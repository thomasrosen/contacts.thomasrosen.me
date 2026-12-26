// Writes registry.json: every calendar component as an item of a shadcn registry, with what it needs.
// Run: npm run registry (then `npx shadcn build` would write the files to publish to public/r).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const DIR = 'src/components/calendar'
const { dependencies, devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
const packages = { ...devDependencies, ...dependencies }
const files = (dir, end) => readdirSync(dir).filter((f) => end.test(f)).map((f) => `${dir}/${f}`)
/** Parts of the app that the calendar uses, too. */
const SHARED = { 'src/components/ui/menu.tsx': 'menu', 'src/components/ui/surface.ts': 'surface', 'src/components/icons.ts': 'icons', 'src/components/icon.tsx': 'icon', 'src/components/Grouped.tsx': 'grouped', 'src/components/DatePart.tsx': 'date-part' }
const LIB = files(`${DIR}/lib`, /\.ts$/)
const nameOf = (file) => (file.startsWith(`${DIR}/lib/`) ? 'calendar-lib' : (SHARED[file] ?? path.basename(file).replace(/\.tsx?$/, '')))
const titleOf = (name) => name[0].toUpperCase() + name.slice(1).replaceAll('-', ' ')
/** The comment above the component that has the name of the file. */
const describe = (code, name) => {
  const component = name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  const at = code.search(new RegExp(`export (function|const) ${component}\\b`))
  const end = code.lastIndexOf('*/', at), gap = code.slice(end + 2, at)
  if (at < 0 || end < 0 || gap.trim()) return undefined
  return code.slice(code.lastIndexOf('/**', end) + 3, end).replace(/\s*\n\s*\*\s?/g, ' ').replaceAll('`', '').trim()
}

function needs(own, sources) {
  const npm = new Set(), registry = new Set()
  for (const file of sources) {
    for (const [, from] of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
      if (from.startsWith('@/components/ui/') && !SHARED[`src/${from.slice(2)}.tsx`]) registry.add(from.slice(16))
      else if (from.startsWith('@/components/') && !from.includes('/calendar/')) {
        const name = SHARED[`src/${from.slice(2)}.tsx`] ?? SHARED[`src/${from.slice(2)}.ts`]
        if (!name) throw new Error(`${file}: ${from} isn't part of the registry`)
        registry.add(name)
      }
      else if (from.startsWith('.')) {
        const name = nameOf(path.join(path.dirname(file), `${from}.tsx`))
        if (name !== own) registry.add(name)
      } else if (!from.startsWith('@/') && from !== 'react' && from !== 'react-dom') {
        const pkg = from.split('/').slice(0, from.startsWith('@') ? 2 : 1).join('/')
        if (!packages[pkg]) throw new Error(`${file}: ${pkg} isn't in package.json`)
        npm.add(pkg)
      }
    }
  }
  return { dependencies: [...npm].sort(), registryDependencies: [...registry].sort() }
}
const lib = { name: 'calendar-lib', type: 'registry:lib', title: 'Calendar lib', description: 'Time, repetition, layout, language and motion for the calendar components.', ...needs('calendar-lib', LIB), files: [...LIB.map((p) => ({ path: p, type: 'registry:lib', target: p.slice(4) })), { path: `${DIR}/calendar.css`, type: 'registry:file', target: 'components/calendar/calendar.css' }] }
const component = (file) => {
  const name = nameOf(file)
  return { name, type: 'registry:component', title: titleOf(name), description: describe(readFileSync(file, 'utf8'), name), ...needs(name, [file]), files: [{ path: file, type: 'registry:component', target: file.slice(4) }] }
}
const items = [lib, ...Object.keys(SHARED).map(component), ...files(DIR, /\.tsx$/).map(component)]
writeFileSync('registry.json', `${JSON.stringify({ $schema: 'https://ui.shadcn.com/schema/registry.json', name: 'contacts-calendar', homepage: 'https://contacts.thomasrosen.me/kalender/komponenten/', items }, null, 2)}\n`)
console.log(`${items.length} items, without a description: ${items.filter((i) => !i.description).map((i) => i.name).join(', ') || 'none'}`)
