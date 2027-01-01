import { useState, type CSSProperties, type ReactNode } from 'react'
import { SPECIMENS } from './calendar/specimens'
import { ArrowRight, Bell, Copy, Heart, Mail, Pencil, Plus, Search, Star, Trash } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuCheckboxItem, MenuGroup, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList } from '@/components/ui/autocomplete'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { GlassPane, glassMenu } from '@/components/glass/Glass'
import type { GlassTint } from '@/components/glass/tint'
import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Group, AddRow, RemoveButton } from '@/components/Grouped'
import { ConnectionAddDialog, type ConnectionEnd } from '@/components/ConnectionAdd'
import { FormRow } from '@/components/FormRows'
import { ListRow, PickRow, RowLine, RowText } from '@/components/ListRow'
import { IconButton } from '@/components/IconButton'
import { PersonContextMenu } from '@/components/PersonActions'
import { AreaSign } from '@/components/AreaSign'
import { AREA_COLORS } from '@/model/areas/list'
import { ChatLine } from '@/components/chat/ChatWindow'
import type { Line } from '@/model/chat'
import { MenuHelp } from '@/components/Help'
import { ThingAvatar } from '@/components/ThingAvatar'
import { CalendarFilter } from '@/components/CalendarFilter'
import { MapFilter, MapOptions } from '@/components/MapOptions'
import { OptionGroup, PickBadge, ViewOptions } from '@/components/ViewOptions'
import { Column, Columns, Hero } from '@/components/Columns'
import { mediaOf } from '@/model/mediaStore'
import { getThing } from '@/model/ops'
import { ProfilePhotoItem } from '@/components/photo/ProfilePhotoItem'
import picture from './example.webp'
import { useExamples } from './stage'

/*
 * Examples that are put together by hand, by the id of the entry ("ui/menu"), because several
 * components only make sense together. Everything else is shown without them (fill.tsx).
 */

export const Case = ({ name, children }: { name?: string; children: ReactNode }) => (
  <figure className="min-w-0">
    {children}
    {name && <figcaption className="mt-2 text-xs text-muted-foreground">{name}</figcaption>}
  </figure>
)
export const Cases = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-start gap-x-8 gap-y-6">{children}</div>

const CITIES = ['Berlin', 'Bonn', 'Hamburg', 'Köln', 'Stockholm']

/** One of everything that can stand in the chat. */
const CHAT: Line[] = [
  { id: '1', kind: 'me', text: 'Jonas war gestern mit seiner Schwester Nele in der Sternwarte.', clips: ['audio'], pictures: ['photo-1'] },
  { id: '2', kind: 'plan', plan: { text: 'Nele ist neu, Jonas gibt es schon.', items: [{ name: 'Nele Hansen', kind: 'person', details: ['Schwester von Jonas'] }, { name: 'Jonas', kind: 'person', id: 'jonas', details: [] }, { name: 'Besuch in der Sternwarte', kind: 'event', details: ['Gestern, mit Jonas und Nele'] }], questions: ['Heißt Nele auch Hansen?'] } },
  { id: '3', kind: 'done', ids: ['jonas'] },
  { id: '4', kind: 'claude', text: 'Eingetragen, der Termin steht im Kalender.' },
  { id: '5', kind: 'error', reason: 'limit' },
]

const ENDS: [string, [ConnectionEnd, ConnectionEnd]][] = [
  ['Organisation und Person', ['sternwarte', ['person']]],
  ['Person und Organisation', ['mira', ['org']]],
  ['Person und Person', ['mira', ['person']]],
  ['Beide Seiten offen', [['person', 'org'], ['person', 'org']]],
]
function NewConnection({ ends }: { ends: [ConnectionEnd, ConnectionEnd] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Öffnen</Button>
      <ConnectionAddDialog ends={ends} open={open} onOpenChange={setOpen} />
    </>
  )
}

function Items() {
  const [on, setOn] = useState(true), [sort, setSort] = useState('name')
  return (
    <>
      <MenuGroup>
        <MenuLabel>Person</MenuLabel>
        <MenuItem><Pencil /> Bearbeiten</MenuItem>
        <MenuItem><Copy /> Kopieren</MenuItem>
        <MenuItem disabled><Mail /> E-Mail</MenuItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuSub>
        <MenuSubTrigger><Star /> Sortieren</MenuSubTrigger>
        <MenuSubContent>
          <MenuRadioGroup value={sort} onValueChange={(v) => setSort(String(v))}>
            <MenuRadioItem value="name">Name</MenuRadioItem>
            <MenuRadioItem value="new">Neueste</MenuRadioItem>
          </MenuRadioGroup>
        </MenuSubContent>
      </MenuSub>
      <MenuCheckboxItem checked={on} onCheckedChange={setOn}><Heart /> Favorit</MenuCheckboxItem>
      <MenuSeparator />
      <MenuItem variant="destructive"><Trash /> Löschen</MenuItem>
      <MenuHelp id="select" />
    </>
  )
}

const Menus = () => (
  <div className="flex flex-wrap items-start justify-center gap-6">
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger render={<Button variant="outline" />}>Menü</DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <Items />
      </DropdownMenuContent>
    </DropdownMenu>
    <ContextMenu>
      <ContextMenuTrigger className="ml-40 flex h-32 w-52 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">Rechtsklick</ContextMenuTrigger>
      <ContextMenuContent>
        <Items />
      </ContextMenuContent>
    </ContextMenu>
  </div>
)

const ProfilePhoto = () => (
  <div className="flex h-24 justify-center">
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger render={<Button variant="outline" />}>Menü</DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <ProfilePhotoItem m={mediaOf('photo-1')!} id="mira" onFail={() => {}} />
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
)

const TINTS: [string, GlassTint | undefined][] = [['Ohne', undefined], ['Weiß', 'white'], ['Rot', 'red'], ['Orange', 'orange'], ['Gelb', 'yellow'], ['Grün', 'green'], ['Blau', 'blue'], ['Violett', 'purple'], ['#00b3a4', '#00b3a4'], ['rgb(255 105 180)', 'rgb(255 105 180)']]
const GROUNDS: [string, CSSProperties][] = [
  ['Auf einem Foto', { background: `url(${picture}) center / cover` }],
  ['Auf Farben', { background: 'conic-gradient(from 40deg, #ff5f6d, #ffc371, #7ed957, #38b6ff, #a56bff, #ff5f6d)' }],
  ['Auf Streifen', { background: 'repeating-linear-gradient(115deg, #fff 0 14px, #222 14px 22px, #f7b 22px 40px, #4ad 40px 52px)' }],
  ['Auf Weiß', { background: '#fff' }],
  ['Auf Schwarz', { background: '#000' }],
]
const Tints = ({ flat }: { flat?: boolean }) => (
  <div className="flex flex-wrap gap-2.5">
    {TINTS.map(([name, tint]) => <GlassButton key={name} flat={flat} tint={tint} className="h-11 px-4 text-sm font-medium">{name}</GlassButton>)}
  </div>
)
/** All there is of the button of glass, on what it may have to lie on. */
const GlassButtons = () => (
  <div className="space-y-6">
    {GROUNDS.map(([name, style]) => (
      <Case key={name} name={name}>
        <div className="space-y-4 rounded-3xl p-5 ring-1 ring-border" style={style}>
          <Tints />
          <Tints flat />
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassButton className="size-9" title="Klein"><Plus className="size-4" /></GlassButton>
            <GlassButton className="size-11" title="Mittel"><Plus className="size-5" /></GlassButton>
            <GlassButton className="size-13" title="Groß"><Plus className="size-6" /></GlassButton>
            <GlassButton on className="size-11" title="Eingeschaltet"><Star className="size-5" /></GlassButton>
            <GlassButton disabled className="size-11 [&>svg]:opacity-40" title="Geht gerade nicht"><Pencil className="size-5" /></GlassButton>
            <GlassButton className="h-11 gap-2 px-4 text-sm font-medium"><Mail className="size-5" /> Nachricht</GlassButton>
            <GlassGroup as="label" className="h-11 w-56 gap-2 px-4">
              <Search className="size-5 shrink-0" />
              <input placeholder="Suchen" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
            </GlassGroup>
          </div>
        </div>
      </Case>
    ))}
    <Case name="Auf Glas: hier immer flach">
      <div className="rounded-3xl p-5" style={GROUNDS[1][1]}>
        <div className={`${glassMenu} relative w-fit max-w-full`}><GlassPane className="p-4"><Tints flat /></GlassPane></div>
      </div>
    </Case>
  </div>
)

function People({ children }: { children: (t: (id: string) => ReturnType<typeof getThing>) => ReactNode }) {
  const { sync } = useExamples()
  return children((id) => getThing(sync.doc, id))
}

export const EXAMPLES: Record<string, () => ReactNode> = {
  'chat/ChatWindow': () => <div className="grid max-w-lg gap-4 rounded-2xl bg-muted p-4">{CHAT.map((l) => <ChatLine key={l.id} line={l} onClose={() => {}} />)}</div>,
  ConnectionAdd: () => <Cases>{ENDS.map(([name, ends]) => <Case key={name} name={name}><NewConnection ends={ends} /></Case>)}</Cases>,
  'glass/GlassButton': GlassButtons,
  'photo/ProfilePhotoItem': ProfilePhoto,
  'ui/menu': Menus,
  'ui/popover': () => (
    <div className="flex justify-center">
      <Popover defaultOpen>
        <PopoverTrigger render={<Button variant="outline" />}>Fenster</PopoverTrigger>
        <PopoverContent>
          <span className="font-medium">Größe</span>
          <Input defaultValue="100 %" aria-label="Größe" />
        </PopoverContent>
      </Popover>
    </div>
  ),
  'ui/dialog': () => (
    <Dialog defaultOpen>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Kategorie löschen?</DialogTitle>
          <DialogDescription>Die Verbindungen bleiben erhalten.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline">Abbrechen</Button>
          <Button variant="destructive">Löschen</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  'ui/drawer': () => (
    <Drawer defaultOpen modal={false} disablePointerDismissal>
      <DrawerContent>
        <div className="p-6 text-center font-medium">Inhalt</div>
      </DrawerContent>
    </Drawer>
  ),
  'ui/avatar': () => (
    <Cases>
      {(['sm', 'default', 'lg'] as const).map((size) => (
        <Case key={size} name={size}>
          <div className="flex gap-2">
            <Avatar size={size}><AvatarImage src={picture} /><AvatarFallback>MS</AvatarFallback></Avatar>
            <Avatar size={size}><AvatarFallback>MS</AvatarFallback></Avatar>
          </div>
        </Case>
      ))}
    </Cases>
  ),
  'ui/autocomplete': () => (
    <Autocomplete items={CITIES}>
      <AutocompleteInput placeholder="Ort" className="w-56" />
      <AutocompleteContent>
        <AutocompleteList>{(x: string) => <AutocompleteItem key={x} value={x}>{x}</AutocompleteItem>}</AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  ),
  'ui/combobox': () => (
    <Combobox items={CITIES} defaultValue="Köln">
      <ComboboxInput placeholder="Ort" className="w-56" showClear />
      <ComboboxContent>
        <ComboboxEmpty>Nichts gefunden</ComboboxEmpty>
        <ComboboxList>{(x: string) => <ComboboxItem key={x} value={x}>{x}</ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
  'ui/input-group': () => (
    <div className="grid w-72 gap-4">
      <InputGroup><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput placeholder="Suchen" /></InputGroup>
      <InputGroup><InputGroupInput placeholder="E-Mail" /><InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label="Weiter"><ArrowRight /></InputGroupButton></InputGroupAddon></InputGroup>
    </div>
  ),
  'ui/switch': () => (
    <Cases>
      {(['default', 'sm'] as const).flatMap((size) => [
        <Case key={size} name={size}><div className="flex gap-3"><Switch size={size} defaultChecked aria-label="An" /><Switch size={size} aria-label="Aus" /></div></Case>,
        <Case key={`${size}-disabled`} name={`${size}, disabled`}><div className="flex gap-3"><Switch size={size} defaultChecked disabled aria-label="An" /><Switch size={size} disabled aria-label="Aus" /></div></Case>,
      ])}
    </Cases>
  ),
  'ui/toggle-group': () => (
    <Cases>
      {(['default', 'outline'] as const).map((variant) => (
        <Case key={variant} name={variant}>
          <ToggleGroup variant={variant} defaultValue={['monat']}>
            {['Tag', 'Woche', 'Monat'].map((x) => <ToggleGroupItem key={x} value={x.toLowerCase()}>{x}</ToggleGroupItem>)}
          </ToggleGroup>
        </Case>
      ))}
    </Cases>
  ),
  ListRow: () => (
    <People>
      {(t) => (
        <div className="grid max-w-md gap-1">
          <ListRow><ThingAvatar thing={t('mira')} size={40} /><RowText title="Mira Sommer" sub="Köln" /></ListRow>
          <ListRow current><ThingAvatar thing={t('jonas')} size={40} /><RowText title="Jonas Sommer" sub="Köln" /></ListRow>
          <ListRow top><ThingAvatar thing={t('sofia')} size={40} /><RowText title="Sofia Lindqvist" sub="Stockholm"><RowLine>befreundet mit Mira</RowLine></RowText></ListRow>
          <PickRow><ThingAvatar thing={t('amir')} size={28} /><RowText title="Amir Haddad" /></PickRow>
        </div>
      )}
    </People>
  ),
  Grouped: () => (
    <div className="max-w-md">
      <Group title="Kontakt">
        <FormRow label="Telefon">+49 221 5550123</FormRow>
        <div className="flex items-center pr-2"><div className="flex-1"><FormRow label="E-Mail">mira@example.org</FormRow></div><RemoveButton onClick={() => {}} /></div>
        <AddRow label="Adresse hinzufügen" onClick={() => {}} />
      </Group>
    </div>
  ),
  AreaSign: () => (
    <Cases>
      <Case name="ein Bereich">
        <AreaSign colors={[AREA_COLORS[0]]} />
      </Case>
      <Case name="zwei">
        <AreaSign colors={AREA_COLORS.slice(0, 2)} />
      </Case>
      <Case name="drei">
        <AreaSign colors={AREA_COLORS.slice(0, 3)} />
      </Case>
      <Case name="keiner">
        <AreaSign colors={[]} />
      </Case>
      <Case name="md">
        <AreaSign colors={AREA_COLORS.slice(0, 3)} size="md" />
      </Case>
      <Case name="lg">
        <AreaSign colors={AREA_COLORS.slice(0, 2)} size="lg" />
      </Case>
    </Cases>
  ),
  IconButton: () => (
    <Cases>
      {(['sm', 'default', 'lg'] as const).map((size) => (
        <Case key={size} name={size}><div className="flex gap-1"><IconButton size={size} title="Hinzufügen"><Plus /></IconButton><IconButton size={size} title="Hinweis"><Bell /></IconButton><IconButton size={size} title="Löschen" disabled><Trash /></IconButton></div></Case>
      ))}
    </Cases>
  ),
  PersonActions: () => (
    <People>
      {(t) => (
        <PersonContextMenu ids={['mira']}>
          <div className="flex w-fit items-center gap-3 rounded-xl border border-dashed p-4 text-sm"><ThingAvatar thing={t('mira')} size={40} /> Rechtsklick oder gedrückt halten</div>
        </PersonContextMenu>
      )}
    </People>
  ),
  CalendarFilter: () => <CalendarFilter onAdd={() => {}} />,
  MapOptions: () => <div className="flex gap-2"><MapFilter /><MapOptions /></div>,
  ViewOptions: () => {
    const badges = (
      <OptionGroup title="PickBadge" badges>
        <PickBadge icon={<Star />} label="on" n={3} on onClick={() => {}} />
        <PickBadge icon={<Heart />} label="off" n={12} on={false} onClick={() => {}} />
        <PickBadge icon={<Mail />} label="add" onClick={() => {}} />
        <PickBadge small icon={<Mail />} label="small" onClick={() => {}} />
      </OptionGroup>
    )
    return (
      <Cases>
        <Case name="ViewOptions"><ViewOptions help="graph" changed={[]} onReset={() => {}}>{badges}</ViewOptions></Case>
        <Case name="changed"><ViewOptions help="graph" changed={[true, 2]} onReset={() => {}}>{badges}</ViewOptions></Case>
        <Case name="PickBadge">{badges}</Case>
      </Cases>
    )
  },
  Columns: () => (
    <People>
      {(t) => (
        <>
          <Hero picture={<ThingAvatar thing={t('mira')} size={96} />}><h2 className="text-3xl font-semibold">Mira Sommer</h2></Hero>
          <Columns>
            <Column><Group title="Kontakt"><FormRow label="Telefon">+49 221 5550123</FormRow></Group></Column>
            <Column><Group title="Familie"><FormRow label="Partner">Jonas Sommer</FormRow></Group></Column>
          </Columns>
        </>
      )}
    </People>
  ),
  // the components of the calendar have their examples in calendar/specimens.tsx
  ...Object.fromEntries(SPECIMENS.flatMap((g) => g.items).map((x) => [`calendar/${x.file}`, () => <x.Demo />])),
}
