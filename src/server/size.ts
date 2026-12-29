/** "500 GB", "1,5 TB" or a number of bytes, as in a settings file. undefined: no limit, or not to be understood. */
export function bytesOf(text: string | number | undefined): number | undefined {
  const [, n, unit = ''] = /^\s*([\d.,]+)\s*([kmgt]?)b?\s*$/i.exec(String(text ?? '')) ?? []
  const bytes = Number(n?.replace(',', '.')) * 1000 ** ' kmgt'.indexOf(unit.toLowerCase() || ' ')
  return bytes > 0 && Number.isFinite(bytes) ? Math.round(bytes) : undefined
}
