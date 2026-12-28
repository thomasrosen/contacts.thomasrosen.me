/** Its own types only describe the C functions, not the part that is made for JavaScript. */
declare module 'libheif-js/libheif-wasm/libheif.js' {
  type HeifImage = { get_width(): number; get_height(): number; is_primary(): number; display(into: { data: Uint8ClampedArray; width: number; height: number }, done: (result: object | null) => void): void; free(): void }
  type HeifDecoder = { decode(file: Uint8Array): HeifImage[] }
  export default function libheif(options: { wasmBinary: ArrayBuffer }): { HeifDecoder: new () => HeifDecoder }
}
