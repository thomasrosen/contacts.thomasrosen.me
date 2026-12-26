// first of all: nothing here may reach the real address book (sandbox.ts)
import './sandbox'

const { searchParams: asked } = new URL(location.href)
if (asked.has('screen') || asked.has('example')) void import('./screen')
else void import('./page')
