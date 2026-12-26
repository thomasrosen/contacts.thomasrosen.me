/** What scripts/scan.ts read from the code (served by vite.config.ts). */
declare module 'virtual:components' {
  const scan: import('./types').Scan
  export default scan
}
