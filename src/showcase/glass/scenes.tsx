import type { ReactNode } from 'react'
import { Art, COVERS } from './covers'
import berries from './photos/berries.webp'
import flowers from './photos/flowers.webp'
import forest from './photos/forest.webp'
import sky from './photos/sky.webp'

/* What lies behind the glass. Everything is made up; the photos are from Unsplash: Jerry Adney, veeterzy, Cas Cornelissen, Arvee Marie. */

const page = 'pt-[calc(env(safe-area-inset-top)+4.5rem)] pb-[calc(env(safe-area-inset-bottom)+12rem)]'

function Shelf({ title, from, size = 'w-36 sm:w-44' }: { title: string; from: number; size?: string }) {
  const covers = [...COVERS.slice(from), ...COVERS.slice(0, from)]
  return (
    <section className="grid gap-3">
      <h2 className="px-5 text-xl font-semibold">{title}</h2>
      <div className="flex gap-3 overflow-x-auto px-5 [scrollbar-width:none]">
        {covers.map((c) => (
          <figure key={c.title} className={`shrink-0 ${size}`}>
            <Art cover={c} className="aspect-square w-full rounded-lg" />
            <figcaption className="truncate pt-1.5 text-sm leading-tight">{c.title}<span className="block truncate text-muted-foreground">{c.artist}</span></figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}

const Music = () => (
  <div className={`grid gap-8 ${page}`}>
    <Shelf title="Für dich" from={0} size="w-64 sm:w-80" />
    <Shelf title="Zuletzt gehört" from={2} />
    <Shelf title="Leise" from={7} />
    <Shelf title="Playlists" from={5} size="w-64 sm:w-80" />
    <Shelf title="Neu" from={11} />
    <Shelf title="Laut" from={4} />
    <Shelf title="Noch einmal" from={9} size="w-64 sm:w-80" />
  </div>
)

const Photos = () => <>{[forest, berries, flowers, sky].map((src) => <img key={src} src={src} alt="" className="h-dvh w-full object-cover" />)}</>

const NOTES: [string, string][] = [
  ['#ffd95c', 'Geschenk für Mira: das Buch über Wale, das sie im Laden zweimal in der Hand hatte.'],
  ['#ffe680', 'Jonas fragen, wie das Café am Kanal hieß.\nEs hatte grüne Stühle.'],
  ['#ffcf3f', 'Umzug: Kartons, Klebeband, die gute Lampe zuletzt.'],
  ['#ffd95c', 'Beim nächsten Treffen Fotos vom Sommer mitbringen und endlich die Namen auf die Rückseite schreiben.'],
  ['#ffe680', 'Rezept von Oma: zwei Eier mehr als im Heft steht.'],
  ['#ffcf3f', 'Lea hat im Mai eine neue Stelle angefangen.'],
]
const Notes = () => (
  <div className={`mx-auto grid max-w-3xl gap-4 px-4 text-black sm:grid-cols-2 ${page}`}>
    {[...NOTES, ...NOTES].map(([colour, text], i) => <p key={i} className="min-h-44 rounded-sm p-5 text-lg leading-snug whitespace-pre-line shadow-md" style={{ background: colour }}>{text}</p>)}
  </div>
)

const LINES = ['Mira Sommer', 'Jonas Feld', 'Lea Winter', 'Ada Kranz', 'Theo Berg', 'Nele Hafen', 'Emil Stern', 'Ida Wald', 'Oskar Lind', 'Frida Moor']
const Text = () => (
  <div className={`mx-auto max-w-2xl px-5 ${page}`}>
    {[0, 1, 2].flatMap((n) => LINES.map((name, i) => (
      <div key={`${n}-${name}`} className="flex items-center gap-3 border-b py-3">
        <Art plain cover={COVERS[(i * 3 + n) % COVERS.length]} className="size-11 rounded-full" />
        <p className="text-lg leading-tight">{name}<span className="block text-sm text-muted-foreground">+49 221 5550{String(100 + i * 7 + n)}</span></p>
      </div>
    )))}
  </div>
)

export const SCENES: Record<'music' | 'photos' | 'notes' | 'text', () => ReactNode> = { music: Music, photos: Photos, notes: Notes, text: Text }
