import type { ReactNode } from 'react'

/* Invented album covers, drawn: strong colours, hard edges, big type, so one sees what glass does with them. */

type Cover = { title: string; artist: string; art: ReactNode; ink?: string; ground: string }
const range = (n: number) => [...Array(n).keys()]

const rays = (a: string, b: string, x = 0, y = 100) => range(12).map((i) => <circle key={i} cx={x} cy={y} r={150 - i * 12} fill={i % 2 ? a : b} />)
const stripes = (...colours: string[]) => colours.map((c, i) => <rect key={i} y={(100 / colours.length) * i} width="100" height={100 / colours.length + 0.5} fill={c} />)
/** Soft spots of colour. As gradients: Safari knows no CSS filter inside a drawing. */
const blobs = (...list: [string, number, number, number][]) =>
  list.map(([c, x, y, r]) => {
    const id = `blob-${c.slice(1)}-${x}-${y}`
    return (
      <g key={id}>
        <radialGradient id={id}><stop offset="0.25" stopColor={c} /><stop offset="1" stopColor={c} stopOpacity="0" /></radialGradient>
        <circle cx={x} cy={y} r={r * 1.5} fill={`url(#${id})`} />
      </g>
    )
  })
const checks = (a: string) => range(8).flatMap((y) => range(8).map((x) => (x + y) % 2 === 0 && <rect key={`${x}-${y}`} x={x * 12.5} y={y * 12.5} width="12.5" height="12.5" fill={a} />))
const dots = (a: string) => range(9).flatMap((y) => range(9).map((x) => <circle key={`${x}-${y}`} cx={x * 12.5} cy={y * 12.5} r={1 + ((x * y) % 5)} fill={a} />))
const waves = (a: string) => range(9).map((i) => <path key={i} d={`M0 ${i * 12}q12.5 -14 25 0t25 0t25 0t25 0`} fill="none" stroke={a} strokeWidth="4" />)

export const COVERS: Cover[] = [
  { title: 'Chill', artist: 'Für dich', ground: '#1c4f86', art: blobs(['#1d3f7c', 10, 10, 50], ['#46b04a', 85, 0, 30], ['#5ed3da', 70, 60, 45], ['#2a86b8', 10, 90, 40]) },
  { title: 'Neue Musik', artist: 'Für dich', ground: '#f0545b', art: blobs(['#f7a8a3', 10, 10, 40], ['#e5202b', 80, 25, 34], ['#f98fa0', 60, 90, 45], ['#ffd2c9', 10, 80, 22]) },
  { title: 'Dezember', artist: 'Ada Winter', ground: '#ec5b62', art: rays('#f59b98', '#e9434d'), ink: '#111' },
  { title: 'Kobalt', artist: 'Blaue Stunde', ground: '#1237d6', art: <><circle cx="50" cy="58" r="30" fill="#ffd400" /><rect y="58" width="100" height="42" fill="#0b1f86" /></> },
  { title: 'Schach', artist: 'Trio Nord', ground: '#fff', art: checks('#000'), ink: '#ff3b30' },
  { title: 'Sechs Farben', artist: 'Prisma', ground: '#000', art: stripes('#e8402c', '#f59b1c', '#fdda24', '#3aa655', '#2a6fdb', '#7b3fa0') },
  { title: 'Moos', artist: 'Lichtung', ground: '#1e4d1f', art: blobs(['#7ed321', 30, 30, 30], ['#2f8f2f', 80, 70, 40], ['#c9f26b', 60, 15, 16]) },
  { title: 'Weiß', artist: 'Ohne Titel', ground: '#fafafa', art: <circle cx="50" cy="60" r="22" fill="#e30613" />, ink: '#111' },
  { title: 'Welle', artist: 'Küste', ground: '#062a4f', art: waves('#37d0e6') },
  { title: 'Konfetti', artist: 'Halbe Note', ground: '#ff2e93', art: dots('#ffe600') },
  { title: 'Nacht', artist: 'Leiser', ground: '#050507', art: blobs(['#3a1c71', 20, 90, 34], ['#d76d77', 90, 100, 20]) },
  { title: 'Orange', artist: 'Mittagspause', ground: '#ff7a00', art: rays('#ff9d2e', '#ff6200', 100, 0) },
  { title: 'Netz', artist: 'Zweite Reihe', ground: '#f3f0e6', art: range(14).map((i) => <path key={i} d={`M${i * 8} 0L${100 - i * 8} 100M0 ${i * 8}L100 ${100 - i * 8}`} stroke="#111" strokeWidth="0.7" />), ink: '#0057ff' },
  { title: 'Violett', artist: 'Samt', ground: '#4a00c8', art: blobs(['#ff4ecd', 20, 20, 30], ['#00d4ff', 90, 80, 30], ['#7a1bff', 60, 40, 30]) },
]

export const Art = ({ cover: { ground, art, title, ink = '#fff' }, plain, className }: { cover: Cover; plain?: boolean; className?: string }) => (
  <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className={className} style={{ background: ground }}>
    {art}
    {!plain && <text x="7" y="18" fontSize="12.5" fontWeight="700" letterSpacing="-0.4" fill={ink}>{title}</text>}
  </svg>
)
