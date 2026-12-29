/** Says when the next timer is over. Pages in the background are only woken once a minute, workers are not. */
let next: ReturnType<typeof setTimeout> | undefined
onmessage = ({ data }: MessageEvent<number | null>) => {
  clearTimeout(next)
  if (data !== null) next = setTimeout(() => postMessage(null), data)
}
