# Oberfläche

Wie die App aufgeteilt ist und woraus sie gebaut wird. Alle Bausteine zum Ansehen: https://contacts.thomasrosen.me/components/. Die Regeln für neue Bausteine stehen in [`CLAUDE.md`](../../CLAUDE.md).

## Aufteilung

- Der große Bereich zeigt eine Ansicht. Adressbuch, Dateien, Notizen und Rezepte sind dieselbe (`<Documents view="files" />`, `doc/Documents.tsx`): Nur `view` sagt, welche es ist, und `GRID_DEFAULTS` in `src/model/gridViews.ts`, womit sie beginnt (Arten, Dateitypen, Liste oder Kacheln, Größe, Reihenfolge, Stapel). Eine weitere solche Ansicht ist ein Eintrag dort, ein Name und ein Icon. Gespeichert wird je Gerät und Ansicht nur, was anders ist (`grids` in `src/state/ui.ts`, gelesen mit `useLook`, geändert mit `setLook`). `takeOld` übernimmt die Einstellungen von vor 2.33
- Woraus sie wählt (Personen, Organisationen, Orte, Termine, Fakten, Dinge und Themen, Rezepte, Notizen, Dateien), steht in `src/model/everything.ts` und `src/components/everything.ts`, auch für den Graphen. Zwei Knöpfe: „Anzeigen“ sagt, was zu sehen ist (`KindFilter`; `parts`, `kinds`), „Darstellung“, wie (`KindOptions`; `across` sagt, wie viele am Handy nebeneinander stehen, `columnsIn` macht daraus die Spalten für jede Breite). `as` sagt, ob je eine Zeile steht („list“) oder Kacheln (`doc/GridRow.tsx`); wie etwas in einer Zeile aussieht, sagt `faceOf` (`EntryFace.tsx`). Was unter welcher Überschrift und in welcher Reihenfolge steht, rechnet `doc/gridParts.ts` aus (`by`, `sort`; Regeln in `src/model/gridOrder.ts`). Nach Name sortiert stehen rechts die Buchstaben (`LetterIndex.tsx`, `lettersOf`), mit Überschriften die der Gruppe, die oben zu sehen ist. Was oben schwebt (Buchstabe, Monat, Art, Überschrift), ist überall `FloatingLabel.tsx`, auch der Monat über den Fotos und die Stadt in der Liste der Orte; welches wann und wie groß, rechnet `src/lib/floating.ts` aus. In der Liste hat jedes eine eigene Zeile, zwischen Kacheln nicht, unter Überschriften erst ab zwölf Einträgen. Es zeichnet beim Scrollen mit `flushSync`, sonst stünde es einen Moment lang noch über den falschen Zeilen. Von Fotos, die nicht im Speicher sind, kommen Name, Zeiten und Kategorien dafür aus `/media/find/more`
- Wie eine Ansicht etwas zeigt, steht in ihrem eigenen Knopf mit den Ebenen (`ViewOptions.tsx`), nie in der Suche. `changed` sagt, was anders ist als am Anfang (die Zahl am Knopf), `onReset` nimmt es zurück. Schalter für Arten sind `PickBadge`, alles andere sind Zeilen in `OptionGroup`. In Zeichnungen steht der Knopf über dem Zoom (`Controls` in `MainViewSwitch.tsx`), im Kalender neben der Wahl von Monat bis Rückblick
- Am Computer steht höchstens eines groß und eines klein, für Benutzer: [Groß und klein nebeneinander](../basics/side-by-side.de-DE.md). Was wo aufgeht, sagen reine Regeln in `src/state/panes.ts`; `open`, `go`, `swap` und `closeSmall` in `src/state/ui.ts` wenden sie an. Klein ist der letzte Eintrag in `history` oder eine Ansicht (`mini`), `side` sagt, auf welcher Seite. Worin zuletzt geklickt wurde, merkt sich `from`. Am Handy gilt das alles nicht, dort entscheidet weiter `opensBeside`
- Gezeichnet wird es in `src/components/Panes.tsx`: Jedes steht in einem `Frame`, der dasselbe Element bleibt, ob groß oder klein. `PaneStage` bewegt sie. Die neue Aufteilung ist sofort da, darüber verblasst ein Standbild der alten. Wer auf ein Canvas zeichnet, das nichts behält, zeichnet bei `beforecopy` noch einmal. Das Bild einer Seite (`data-hero`) wächst in das andere hinein
- Eine Ansicht erfährt nur, wie viel von ihr unter der Karte liegt: `--pane-l` und `--pane-r` in CSS, `paneRoom` (`src/lib/paneRoom.ts`) in px. Ihre Breite misst sie am eigenen Element, nie am Fenster. `small` im Kontext heißt: Sie steht selbst auf der Karte. Karte, Graph, Stammbaum und Organigramm gibt es nur groß (`isDrawing` in `panes.ts`)
- Für Benutzer: [Zurück und Vor](../basics/back.de-DE.md). Es gibt einen Weg für alles, was zu sehen ist (`past`, `future`, `goBack`, `goForward` in `src/state/ui.ts`). Ein `Step` ist ein Abbild des Ganzen: groß ist `page` oder die Ansicht, klein der letzte Eintrag in `panel`. `go` ist ein Schritt im großen Bereich, `navigate` einer im Panel. Darunter bleibt im Panel nur, was noch gebraucht wird (`under`), kein eigener Weg
- `stepKey` sagt, ob sich etwas Sichtbares ändert. Wenn nicht, ist es kein Schritt: bearbeiten, was offen ist, die Angaben zu einem Foto, zum nächsten Foto blättern. Schließen geht dorthin zurück, wo noch nichts daneben stand, Vor öffnet es wieder (`turn`). Wer `Step` erweitert, ergänzt `stepOf`, `at` und `stepKey`
- Die Knöpfe dafür gibt es nur einmal (`StepsBar` in `src/components/SheetNav.tsx`), immer oben links über allem. Zurück ist immer da und blass, wenn es nicht geht, Vor nur, wenn es geht. Eine Leiste, in der sie stehen können, hält mit `StepsPlace` als erstem Kind Platz frei (`--nav-w` sagt, wie viel). Der Platz mit dem höchsten `level` bestimmt, wo sie stehen, ob der Name des Ziels daneben passt und was Zurück vorher noch tut (`onBack`, etwa das Foto verkleinern). Am Handy sind sie weg, solange ein Dialog den Bildschirm füllt: Der hat dort seinen eigenen Ausgang
- Am Handy geht ein Finger vom Rand denselben Schritt (`src/components/edgeSwipe.ts`, höchstens 24 px vom Rand). `nextStep` sagt, wohin, `movesOn`, was sich dabei bewegt. Liegt nur eine Seite oder Datei über einer Ansicht, die bleibt (`over`), oder geht das Sheet auf oder zu, bewegt sich das Echte. Ist es eine andere Ansicht (`all`), wird der Schritt sofort getan, und vom Alten geht ein Standbild mit (`copyOf` aus `Panes.tsx`); lässt man zu früh los, macht `take` ihn rückgängig. Ein Foto sagt mit `photoPulled` selbst, wie es weggeht. Solange nicht klar ist, ob der Finger das meint, erfährt niemand sonst von seiner Bewegung, danach bekommen alle ein `pointercancel`
- Ganz unten stehen das eigene Bild (Einstellungen) und das Suchfeld (`BottomBar`), nie verdeckt: Sie gehören zu keiner Ansicht, sondern liegen über allem (`src/lib/topLayer.tsx`). `--bar-room` sagt, wie viel sie verdecken; ein `SheetDialog` mit Knöpfen unter dem, was scrollt, braucht `foot`. Ganz oben nur Platz für Zurück und Vor, die Ansicht und Hinzufügen (`TopBar`). Am Computer liegt die untere Leiste in der Mitte des Bildschirms, oben stehen feste Favoriten nebeneinander (`FAVOURITES`), das Menü daneben hat alle Ansichten
- Die Karte zeigt die Liste aller Orte über den Knopf „Orte“ im Panel (`src/components/PlacesList.tsx`)

## Oben auf einer Seite

Für Benutzer: [Personen und Organisationen](../basics/people.de-DE.md). Das Bild einer Person, einer Organisation oder eines Dings steht in der Mitte, Name und Knöpfe darunter (`Hero` in `src/components/Columns.tsx`). Rundherum liegt, was dazugehört (`src/components/Around.tsx`, `src/model/around.ts`).

- Jedes hat einen festen Platz neben oder über dem Bild, nie unter dem Namen, keines auf einem anderen. Die Plätze sind gewürfelt, mit der ID als Startwert, also jedes Mal gleich
- Die ersten liegen am nächsten: Wird die Seite schmaler, fallen nur die äußeren weg. Bis zu 18, unter 560 px Breite bis zu 12 und kleiner
- Sind es weniger als fünf, füllen bis zu drei graue Flächen auf. Gibt es gar nichts, bleibt es leer. Beim Bearbeiten steht nichts um das Bild

## Panel und Sheet

- Was rechts (Computer) oder im Sheet (Handy) offen ist, liegt über der Ansicht, die darunter bleibt, wie sie ist
- Am Handy ist es ein ziehbares Sheet (shadcn `Drawer` auf Base UI, `src/components/ui/drawer.tsx`) (`EditorSheet` in `src/App.tsx`). Für Benutzer: [Seiten am Handy](../basics/phone-pages.de-DE.md). Solange es nicht ganz oben ist, scrollt ein Finger den Inhalt nicht, sondern zieht das Sheet, sonst käme man nie ans Ende. Ein schneller Wisch nach unten geht nur eine Stufe weiter und schließt erst vom Titel aus. Ganz oben steht sein Kopf auf `--safe-t` + 0.5rem, so hoch wie die Knöpfe jeder Ansicht. Was auf der Karte eine Nadel hat, geht dort erst halb auf, alles andere ganz; Bearbeiten zieht es ganz auf
- Kopf (`src/components/SheetNav.tsx`): in der Mitte der Titel, rechts „Bearbeiten“. Am Computer stehen links der rote und der grüne Punkt (`WindowDots.tsx`). Am Handy schwebt dort Zurück, geschlossen wird mit einem Wisch; den Knopf gibt es nur für Tastatur und Screenreader. Personen und Organisationen sieht man erst an (`src/hooks/useEditing.ts`), neue sind gleich zum Bearbeiten offen
- Jeder Klick auf eine Person ist ein neuer Schritt
- Ein Tipp auf die kleine Karte eines Orts schiebt das Sheet nach unten und fährt die große Karte dorthin

## Auswahl und Menü

Für Benutzer: [Auswählen](../basics/select.de-DE.md).

- Alles Ausgewählte steht in einer Liste (`picked` in `src/state/ui.ts`): die ID für alles aus dem Adressbuch, `file:` und ID für Fotos und Dateien, `entry:` mit Objekt und Eintrag für eine Telefonnummer oder ein Datum. Gelesen wird sie nur mit `src/model/picks.ts`. Nach dem Neuladen fehlen darin die Dateien
- Was sich auswählen lässt, sagt es an seinem Element: `data-pick`, für einen Stapel `{...pickAll(picks)}` (`src/components/picks.ts`). Bilder von Personen (`data-person-menu`) und Fotos (`button[data-media]`) zählen von selbst. Beim Rechteck und bei allem zählt das äußerste davon, beim Klick das innerste
- Bereiche des Fensters tragen `data-picks` (`list`, `view`, `page`, `panel`, `file`). Eine Zeichnung mit eigenem Rechteck hat `data-picks-own` (Graph, Karte, Stammbaum, Organigramm). Wo Ziehen schon etwas anderes tut, steht `data-no-pick`, wo Ziehen mit Alt etwas tut, `data-alt-drag`
- Das Rechteck, ⌘ und Strg mit Klick oder A, Alt mit Klick und der gestrichelte Rahmen stehen in `src/components/Picking.tsx`. Auf dem Mac macht der Browser aus Strg und Klick einen Rechtsklick, der hier wieder zum Klick wird
- Eine Ansicht, die nicht alles auf der Seite hat (lange Listen, Canvas), nennt mit `useAllPicks`, was ⌘A auswählt
- Ausgewähltes bekommt von selbst `data-picked` und damit seinen Rand (`src/index.css`). `data-pick-look`: Es zeigt es selbst
- Text der Oberfläche lässt sich nicht markieren (`user-select: none` am `body`). Text zum Lesen bekommt `select-text`, ein ganzer Text `data-doc-text`. Kopiert wird er als Markdown (`src/lib/markdownOf.ts`), Erwähnungen über `data-ref`
- Rechtsklick und langes Drücken öffnen überall dasselbe Menü (`PersonMenus` in `src/components/PersonActions.tsx`, gebaut mit `src/components/ui/menu.tsx`). Ein Menü mit eigenen Einträgen nimmt `PickItems` dazu: Auswählen und Bereich. Ein Tipp daneben schließt es nur. Zeilen und Kacheln im Adressbuch haben kein eigenes (`PersonContextMenu`): Kommt von einem anderen Gerät etwas dazu, rutschen sie weiter und werden neu gebaut, und das Menü ginge mit zu
- Ein Klick neben ein Menü, ein kleines Fenster (`PopoverContent`) oder eine Auswahlliste (`ComboboxContent`) schließt nur das. Dazwischen liegt ein unsichtbarer Vorhang (`src/lib/curtain.tsx`), der von selbst dabei ist. Was über den Menüs liegt, ist so lange abgeschaltet: die oberste Ebene und alles mit `data-floats`. Keinen Vorhang haben Vorschläge, die beim Tippen neben dem Text stehen (`initialFocus={false}`, `Autocomplete`), und das Fenster der Suche
- Was ein Menü hat, wird unter dem Finger sofort etwas kleiner. Ist das Menü offen, steht eine Kopie davon an seiner Ober- oder Unterkante, am alten Platz bleibt es blass zurück (`src/components/lift.ts`). Das gilt von selbst für alles, was `ContextMenuContent` öffnet. Gemeint ist das Element, zu dem das Menü gehört; `data-lift` nennt ein anderes, etwa Bild und Namen zusammen im Stammbaum. Eine Zeichnung, in der etwas kein Element ist (Graph, Schilder der Karte), stellt mit `standIns` so lange eines an seinen Platz. Ist zu wenig Platz, wird erst die Kopie kleiner, dann rückt das Menü ein Stück hoch oder runter
- Mit der Maus endet die Auswahl beim nächsten einfachen Klick, mit dem Finger erst, wenn man sie aufhebt. Sie bleibt beim Wechsel der Ansicht und steht über dem Suchfeld (`PickedBar`). Nur dort steht „Auswahl aufheben“, und ein Klick auf die Anzahl öffnet das Menü für alles Ausgewählte. Nach dem Rechteck geht es nicht von selbst auf
- Auf der Karte zeichnet `rowEl` (`mapThings.ts`) die Gruppen: Jedes der drei Bilder ist für sich markiert, nie die Gruppe

## Hilfe an Ort und Stelle

- Was ein Dokument der Hilfe erklärt, öffnet es in einem Fenster über allem (`HelpWindow` in `src/components/Help.tsx`, `over` an `DialogContent`). Was darunter offen war, bleibt offen, auch Menüs. Dafür muss das Fenster innerhalb dessen stehen, woraus es geöffnet wird. Wer selbst auf Klicks oder Escape am Fenster des Browsers hört, lässt `[data-above]` aus. Links im Text sind dort nur Wörter
- Vier Formen: `HelpButton` neben einer Überschrift (`help` an `Group`, `FindGroup`, `SheetHeader`, `OptionGroup`), `HelpTitle` für den Titel eines Dialogs, `MenuHelp` als letzte Zeile eines Menüs und `HelpFoot` als letzte Zeile eines kleinen Fensters, beide mit Trennlinie. Auf einer Seite, die man nur ansieht, fehlen die Knöpfe an den Gruppen

## Graph

Für Benutzer: [Graph](../basics/graph.de-DE.md), [Bereiche im Graphen](../basics/area-graph.de-DE.md).

- `src/components/Graph.tsx` zeichnet auf ein Canvas (`graphDraw.ts`). Was gezeigt wird, sammelt `graphData.ts`, die Schalter stehen in `graphView.ts`
- Das Layout rechnet `graphLayout.ts` im Web Worker (`graphLayout.worker.ts`, d3-force). Gruppen behalten ihren Platz von einem Mal zum nächsten. Brauchen sie mehr Platz, rücken sie nur auseinander, deshalb zieht `drawIn` (`graphIslands.ts`) sie wieder zusammen, sobald sie viel weiter auseinander stehen als nötig. Sonst wächst das Bild mit jedem Umschalten
- Was Personen ohne Verbindung zusammenrückt, sind unsichtbare Anker: gemeinsame Organisationen, Adressen und Familiennamen (`src/model/graphAnchors.ts`), gemeinsame Fotos, Dokumente, Termine und Fakten (`src/model/graphTogether.ts`)
- Rahmen der Bereiche: [Bereiche](areas.md)

## App-Zustand

Wo man in der App ist, steht in einem eigenen Store (Zustand, `src/state/ui.ts`), nur auf dem Gerät (localStorage `ui`), getrennt vom Adressbuch und nicht synchronisiert: Ansicht, Weg zurück und vor, Auswahl, Filter, Kamera von Karte, Graph, Stammbaum und Organigramm, gewählte Familie und Organisation, Scrollpositionen. Nach Neuladen oder Update ist alles wieder da.

## Laden und Aktualisieren

Der Ladebildschirm steht in der `index.html` selbst (`scripts/boot.ts`, `src/splash.css`); `scripts/boot-loader.js` lädt die Dateien der App und füllt dabei den Balken. Neue Versionen: `src/model/appUpdate.ts`, den Fortschritt meldet der Service Worker (`public/sw-progress.js`). Übernommen wird eine nur, wenn jede Datei wirklich ihre ist (`public/sw-check.js`): Während einer Veröffentlichung antwortet Cloudflare auf manche sonst mit der Startseite. Das App-Icon zeichnet `npm run app-icon` in allen Größen.

## Components

`/components/` (Einstellungen → Entwickler-Tools) zeigt alle Bausteine der App mit ihren Varianten, dazu Farben, Schrift, Icons, Animationen und ganze Ansichten. Öffentlich, ohne Passwort: Die Seite läuft mit einem erfundenen Adressbuch im Speicher und erreicht weder den Server noch das Adressbuch auf dem Gerät (`src/showcase/sandbox.ts`). Was sie zeigt, liest `scripts/scan.ts` beim Bauen aus dem Code; Beispiele, die sich nicht raten lassen, stehen in `src/showcase/given.tsx` und `examples.tsx`. Sie wird nach der App für sich gebaut (`vite build --mode components`). Beispielbild: Andromedagalaxie, NASA/JPL-Caltech.

## Glas

`src/components/glass/` ist der Grund für alle Knöpfe, Leisten und Suchfelder, die über einer Ansicht schweben: in Hell und Dunkel gleich, dunkel mit weißer Schrift. Auch Menüs, kleine Fenster und Vorschläge sind aus Glas, große Dialoge nicht. Alle Knöpfe stehen auf [/components/](https://contacts.thomasrosen.me/components/#glass/GlassButton). Auf der Testseite [/components/glass/](https://contacts.thomasrosen.me/components/glass/) hat jeder Wert einen Schieberegler, „Werte kopieren“ gibt sie als CSS aus.

- `Glass.tsx` – nur das Material, in jedes Element mit `relative isolate` und einer Rundung in `--glass-round` zu legen. `clear` für Knöpfe und Leisten, `dense` für Menüs und Fenster: dasselbe Glas, nur stärker getönt. `flat` für alles, was schon auf Glas liegt oder fest in einer Seite steht: kein Schatten, kein Schein aus der Umgebung, nur eine Schicht. Glas liegt nie auf Glas. Nur `backdrop-filter`, kein SVG-Filter: Die Lichtbrechung damit geht in Safari nicht ([245510](https://bugs.webkit.org/show_bug.cgi?id=245510)).
- Drei Schichten in `index.css`, alle Werte sind Variablen (`--glass-…`): ein Blur, der selbst etwas durchlässig ist, damit Kanten dahinter erkennbar bleiben, mit Sättigung, Kontrast und dunkler Tönung (`--glass-tone`: wie hell sie selbst ist, höher heißt heller auch auf Schwarz); ein weicher Schein, der vom Rand nach innen ausläuft; darüber eine sehr feine Linie. Schein und Linie sind unscharf und heller und leuchten in den Farben der Umgebung. Dafür sind sie größer als das Glas und mit `mask` auf den Rand zugeschnitten.
- Sättigung, Kontrast und Tönung sind in einem Filter zusammengerechnet. Als einzelne Schritte sähen sie überall anders aus: Safari auf dem iPhone schneidet zu helle und zu dunkle Farben erst am Ende ab, Chrome nach jedem Schritt. „Davor“ und „danach“ werden deshalb miteinander malgenommen.
- `rubber.ts` – wächst beim Drücken, kommt beim Ziehen ein kleines Stück mit, wird dabei breiter oder höher (nie schräg) und schwingt zurück.
- `GlassButton` (auch als `render` eines Menüs) und `GlassGroup` (mehrere Knöpfe oder ein Feld) sind daraus gebaut und nehmen ihre Farben aus `.glass-float`. Andere Knöpfe gibt es in Leisten nicht. `tint` färbt sie: mit einem Namen, `#hex` oder `rgb()`. Was dahinter liegt, bleibt zu sehen, aber nur noch als hellere und dunklere Töne dieser Farbe, wie mit einer Ebene „Multiplizieren“. `tint.ts` rechnet dafür aus der Farbe die passenden Filter aus. Nicht mit `mix-blend-mode`, das ging zusammen mit `backdrop-filter` in Safari lange nicht ([176830](https://bugs.webkit.org/show_bug.cgi?id=176830)).
- `GlassPane` in einem Element mit `glassMenu` ist jedes Menü und kleine Fenster (`ui/menu`, `ui/popover`, `ui/autocomplete`, `ui/combobox`). Darin gelten überall die dunklen Farben, auch `dark:`.
- Die Schichten sind breiter als der Knopf (`--glass-reach`) und zählen beim Scrollen mit. Deshalb sperrt `overflow-y-auto` in `index.css` die Bewegung zur Seite; was in beide Richtungen scrollen soll, nimmt `overflow-auto`.
- Kein Element um das Glas herum darf `opacity`, `filter`, `mask` oder `clip-path` haben, auch nicht beim Einblenden: Dann scheint nichts mehr durch.

## Kalender-Bausteine

- `src/components/calendar/` – die Bausteine und Ansichten (Monat, Woche, Tage, Tag, Liste, Zeitleiste), unabhängig von der App. Sie bekommen Termine und Aktionen über `CalendarContext`.
- Zoomen (zwei Finger, Trackpad oder Strg und Mausrad) ändert nur eine CSS-Variable (`--row` im Monat, `--hour` in den Tagen); React zeichnet erst neu, wenn sich der Inhalt ändert. Die Seite selbst lässt sich dort nicht vergrößern (`lib/use-pinch.ts`).
- `src/components/calendar/lib/i18n.ts` – alle Texte (bisher Englisch). Eine Sprache dazu: ein weiteres `Messages`-Objekt, `createI18n(locale, texte)` und `I18nContext`.
- `src/showcase/calendar/` – die Beispiele für `/components/` und ihre erfundenen Daten (`data.json`).
- `npm run registry` schreibt `registry.json` (Format der shadcn-Registry); `npx shadcn build` würde daraus die Dateien zum Veröffentlichen machen.
