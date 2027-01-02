# Orte und Karte

Für Benutzer: [Orte](../basics/places.de-DE.md), [Auf der Karte](../basics/map.de-DE.md), [Lebenslauf und Listen](../basics/life-story.de-DE.md), [Live-Standort](../basics/live-location.de-DE.md), [Bilder von Karten](../files/map-sheets.de-DE.md), [Importieren und Exportieren](../connect/import-export.de-DE.md).

## Orte

Ein Ort ist ein Teil einer Adresse oder ein Punkt auf der Karte (`src/model/places.ts`, eine Seite für alle in `src/components/PlacePage.tsx`). Das Café dort ist eine Organisation mit dieser Adresse.

- Jeder Teil einer Adresse ist ein eigener Ort (`src/model/placeLevels.ts`), jeder im nächsten. Diese Orte stehen nirgends: Sie ergeben sich aus den Adressen, die es gibt. Dieselbe Schreibweise ist derselbe Ort (`partKey`: Groß und klein, Leerzeichen, „Str.“), jede andere ein anderer
- In der Datenbank steht ein Ort (Art `place`) erst, wenn jemand etwas festhält, das nur ihm gehört (`src/model/placeParts.ts`, `keepPlace`). Er bleibt dann mit seinem Namen, auch wenn keine Adresse mehr darin liegt

| Eintrag am Ort | Bedeutung |
| --- | --- |
| `adr` | die Adresse. Ihr Wert ist der Name („Alte Post“), der auch ohne Adresse stehen kann |
| `name` | der Name, wenn der Ort vorher etwas anderes war ([Typ ändern](../basics/types.de-DE.md), `src/model/changeKind.ts`). Er gilt vor dem der Adresse (`placeName`, `setPlaceName`) |
| `part` | welcher Teil der Adresse der Ort ist (`street`, `postalCode`, `locality`, `region`, `country` …). Ohne ist er ein Haus oder ein Punkt mit Namen |
| `geo` | die genaue Stelle („Breite,Länge“), ohne sie gilt die der Adresse. Mit `rough` nur ungefähr |
| `orgCategory` | Kategorien, wie an Organisationen |
| `note` | Notizen |

- Auch eine Adresse kann eine Stelle haben („Standort“, `setAddressSpot`): Hat sie eine Hausnummer oder meint sie einen Ort, gehört die Stelle dem Ort und gilt für alle dort, sonst steht sie als `geo` an der Adresse selbst
- Eine Adresse gehört zum Ort im selben Haus (`placesAt`) oder zu dem, der beim Namen ausgewählt wurde (`place` am Eintrag, geht auch ohne Adresse). An Personen und Terminen kann sie außerdem eine Organisation meinen (`org` am Eintrag). Name und Adresse werden dabei kopiert: Zieht das Café um, bleibt die Adresse der Person
- Aufgeräumt wird nur auf Vorschlag (`src/model/placeTidy.ts`): Zwei Schreibweisen wahrscheinlich desselben Orts lassen sich zusammenführen. `mergePlaces` schreibt die Adressen der einen wie die andere und nimmt mit, was am Ort festgehalten war
- Links nach Google Maps, Apple Karten und OpenStreetMap baut `src/model/mapLinks.ts` (`MapItems` in `src/components/MapLinks.tsx`). Sie stehen nur im Menü: bei allem, was sich auswählen lässt (Ort, Adresse), in dessen Menü (`pickQuery`), sonst in einem eigenen (`MapMenu`). Mit Hausnummer wird nach der Postanschrift gesucht, ohne nach Name oder Stadtteil und Ort. OpenStreetMap bekommt eine Nadel, wenn die App die genaue Stelle kennt

## Adressen von Personen

- Was eine Adresse für eine Person ist („Lived“, „Born“, „Visited“, „Want to go“), sagt ihr Label, und dessen Art, was es bedeutet: Besuchte und gewünschte Orte zählen nicht als Wohnort, gewünschte stehen nicht bei den Personen auf der Karte
- „Person hinzufügen“ an einem Ort fragt nach dem Label und trägt die Adresse bei der Person ein. An einer Organisation oder Person entsteht dagegen immer eine Verbindung
- Am Kontakt stehen nur Wohnort und Arbeit von heute, Geburt und Tod (`LifeGroup` in `src/components/LifePage.tsx`). Alles Weitere sind Listen (`src/model/life.ts`): der Lebenslauf und je anderem Label eine eigene. Eine offene Liste ist ein Schritt im Panel (`life`), solange zeigt die Karte nur ihre Orte

## Live-Standort

Wo ein Gerät war, trägt die App selbst als `adr` bei der eigenen Person ein (`src/model/live.ts`), mit dem Label „Live Location“ (Art `live`, fest mitgeliefert: Löschen und Ändern der Art geht nicht, sonst wäre jeder Eintrag ein Wohnort).

- `src/hooks/useLiveLocation.ts` fragt den Standort einzeln ab (beim Öffnen und alle fünf Minuten), nicht dauernd wie die Karte (`whereAmI.ts`). Jedes Gerät vergleicht mit seiner eigenen letzten Stelle, sonst würden sich ein Computer zu Hause und ein Handy unterwegs abwechseln. Der Schalter steht nur auf dem Gerät
- Der Eintrag hat Adresse und genaue Stelle (`geo`), legt also keinen Ort an. Ohne Netz ist die Stelle auch sein Name
- Wer Adressen für irgendetwas außer der Seite der Person durchgeht, nimmt `fixedAddresses` statt `propsOf(t, 'adr')`: Dort fehlen sie
- Er kommt nur in den eigenen Bereich (`ownArea`), geht nicht mit, wenn die Person in einen Bereich gelegt wird (`addThingToArea`), und zählt nicht, wenn Neues seine Bereiche sucht (`areasForNew`)
- Die Person gilt dadurch nicht als geändert (`addPropRaw` ohne `stamp`): Das sähen sonst alle, die sie haben

## Orte importieren

**Google Takeout** (Einstellungen > Importieren > „Orte aus Google Maps…“, `src/components/PlacesImport.tsx`, `src/model/placesImport.ts`): die ZIP-Datei oder einzelne CSV-Dateien von „Gespeichert“, eine je Liste.

- Was einen Namen hat, wird eine Organisation mit Link, Notiz und einer Adresse, die auf einen Ort mit dem Punkt zeigt. Ein Pin ohne Namen wird nur ein Ort
- Heißt eine Liste wie eine Kategorie, ist diese vorausgewählt. Alle anderen stehen auf „Nicht importieren“
- „Went“ und „Want to go“ werden Adressen der eigenen Person: Einträge `adr`, die nur mit Organisation und Ort verbunden sind, ohne Kopie der Adresse. Auf das iPhone und in vCards gehen sie nicht (`isPlaceLink` in `ops.ts`)
- Googles Nummer (`cid`) steht im Link an der Organisation. Daran erkennt ein zweiter Import, was schon da ist, und ergänzt nur
- Geschrieben wird in Schritten von 200, weil der Server jedes Update in einer Zeile (höchstens 2 MB) speichert. Darum geht der Import nur online
- Im Export steht nicht, wo etwas ist. Aus der Nummer lässt sich eine Stelle lesen, die oft auf 200 m stimmt, manchmal aber Kilometer daneben liegt (`src/model/placeLinks.ts`). Sie wird mit `rough` gespeichert und blass und gestrichelt gezeichnet. Danach sucht das Gerät, von dem importiert wurde, alles bei OpenStreetMap (`src/model/placeQueue.ts`, eine Anfrage pro Sekunde, solange die App offen ist). Übernommen wird nur ein Treffer mit demselben Namen in der Nähe (`src/model/placeFind.ts`), was im selben Haus ist, teilt sich einen Ort (`settlePlace`)

**Einzelnes** kommt über einen geteilten Link aus Google Maps oder Apple Karten: in ein Adressfeld eingefügt oder unter Einstellungen > Importieren > Ort (`src/components/PlaceAdd.tsx`, dort gehen auch Koordinaten, eine Stelle auf der Karte oder ein leerer Ort). Kurzen Links folgt der Server (`src/server/placeLink.ts`, nur Google und Apple). Apple nennt Name, Adresse und genaue Stelle, Google nur Name und Adresse. Links auf ganze Listen gehen nicht.

## Karte

Mit Netz eine richtige Karte: Vektorkacheln von OpenFreeMap (OpenStreetMap, ohne Schlüssel) in eigenen Farben (Vorbild: die Karte im Adventskalender), hell und dunkel, mit Hügeln (Höhen von Mapterhorn, `src/model/hills.ts`) und 3D-Gebäuden (Knopf „3D“ kippt sie); Satellit als Schalter (MapTiler, nur online). Weit herausgezoomt ein Globus aus Daten in der App (`src/model/world.json`, Natural Earth 1:50m), der auch ganz ohne Netz da ist. Aussehen: `src/components/mapStyle.ts`, gemeinsamer Einstieg für alle Karten: `src/components/mapEngine.ts`.

Ändert sich die Größe, ist eine Zeichenfläche sofort leer. Deshalb hat jede Karte `trackResize: false` und nimmt `followSize` (`mapEngine.ts`): Sie wird noch im selben Bild neu gezeichnet, sonst flackert sie, während man das Fenster zieht. Solange das dauert, tragen die Bewegungen `goesOn` wie bei einer Geste.

Kacheln bleiben auf dem Gerät (`src/model/tiles.ts`, IndexedDB `map-tiles`), verkleinert auf das, was gezeichnet wird (`tileSlim.ts`, etwa 40 % des Originals), Höhen ebenso:
- höchstens 150 MB. Alle Zoomstufen (4 bis 14) um einen Ort sind zusammen etwa 1,2 MB, nahe Orte teilen sich das meiste
- was bleibt, entscheidet eine Zahl je Kachel: wie viele Personen, Organisationen, Orte und Fotos darin sind und wie oft sie angesehen wurde (halbiert sich alle 45 Tage). Ist das Budget voll, geht die unwichtigste
- was gebraucht wird, holt das Gerät im Hintergrund vorab, höchstens 40 MB am Tag
- fehlt offline eine Kachel, wird die nächstgröbere vergrößert gezeichnet

Umrisse und Stellen von Adressen (Land, Ort, Straße, Haus) kommen von OpenStreetMap über den Worker (`/api/geo/place` = Nominatim, `/api/geo/overpass`), vereinfacht in `geoFetch.ts`. Sie sind ein Cache, nicht im Dokument: Tabelle `geo` im Durable Object, jedes Gerät lädt alles in IndexedDB (`geoCache.ts`). Neue Adressen werden automatisch gesucht; alle auf einmal: Einstellungen → Importieren → „Adressen auf die Karte setzen“.

Was noch nicht gesucht wurde, steht ungefähr da, auch ganz ohne Netz: `src/model/countries.json` (Natural Earth, 30 KB, gebaut mit `scripts/countries.py`) hat die Mitte jedes Landes, die Hauptstädte und einige große Städte, mit ihren Namen auf Deutsch, Englisch und in der Landessprache. `placeOf` (`geoPeople.ts`) nimmt sie nur, wenn die Karte nichts Genaueres weiß (`rough`); solche Adressen zählt der Knopf auf der Karte weiter als „ohne genaue Stelle“. Steht kein Land dabei, zählen nur deutsche Städte.

Bewegen ([Hilfe](../basics/map-move.de-DE.md)): Ziehen, Mausrad und Finger auf dem Bildschirm macht MapLibre, das Trackpad `src/components/mapGestures.ts`:
- Ein Trackpad schickt dieselben Ereignisse wie ein Mausrad. `isMouseWheel` unterscheidet sie an der Größe der Schritte. Beide zoomen, aber nur auf dem Trackpad dreht und kippt Scrollen mit Alt
- Drehen mit zwei Fingern meldet nur Safari einer Seite (`gesturechange`). In der Desktop-App erfährt es das Fenster (`rotate-gesture` von Electron) und gibt es weiter (`onRotate` in `src/desktop/bridge.ts`)
- `moveend` kommt dabei mit jedem Bild. Wer nur am Ende etwas tun will, fragt `goesOn`
- Alt und Ziehen wird für MapLibre ein Ziehen mit Strg (`WorldMap.tsx`). `data-alt-drag` sagt `Picking.tsx`, dass nur ein Klick mit Alt das Menü öffnet

- Organisationen (eckig, mit Logo) stehen an jeder ihrer Adressen, Personen (rund) nur an jedem Wohnort und jeder Arbeit von heute (`currentAddresses` in `src/model/life.ts`). Bei Organisationen heißen sie „Standorte“ (dasselbe Feld `adr`, eigene Label-Vorschläge in `src/model/fields.ts`). Fotos stehen als kleine Abzüge dort, wo sie aufgenommen wurden
- Orte und Organisationen haben überall dasselbe Zeichen (`src/model/sign.ts`): rund oder eckig, Verlauf in der Farbe ihrer Kategorie, Rand passend zur Karte, Symbol oder Bild. Farben für hell und dunkel macht `shadesOf`. Auf der Karte malt es `src/components/signDraw.ts`, sonst zeigt `PlaceSign.tsx` die Nadel eines Orts und `ThingAvatar.tsx` die eckige Fläche einer Organisation
- Alle anderen Adressen und Orte ohne Namen sind Punkte (`src/model/mapDots.ts`): in der Farbe der Kategorie des Orts, sonst der Bezeichnung, wenn alle dort dieselbe haben, sonst grau. Kein Punkt kommt dazu, wo im selben Haus (bis 8 m) schon ein Zeichen oder Gesicht steht, oder wenn die Adresse eine Organisation meint, die höchstens 300 m weiter steht. Offen ist auch ein Punkt eine Nadel
- Die kleinen Zeichen zeichnet MapLibre selbst (`signLayer` in `src/components/mapThings.ts`), damit auch Hunderte gehen. Der Name steht rechts oder gar nicht: Die unsichtbare Ebene `place-blocks` liegt darüber und wird deshalb zuerst gesetzt, so weicht er Zeichen, Personen und Fotos aus. Was angetippt wurde, wird gerechnet und nicht die Karte gefragt, denn die kennt nur, was schon gezeichnet ist. Ein Finger öffnet beim Loslassen (`touchend`) und wartet nicht auf den Klick: Beim Halten kommt ein Bild des Zeichens auf die Seite, und Safari auf dem iPhone schickt keinen Klick, wenn beim Antippen etwas Neues auftaucht, das auf Klicks hört (`ContentChangeObserver` in WebKit)
- Was offen ist, ist eine Nadel aus HTML (`needleEl`), aus einem Stück und ohne Rand, den haben nur die kleinen Zeichen: Das Element ist 0 px groß und sitzt genau auf der Stelle, alles andere steht darum herum, auch der Drehpunkt des Wackelns. So bleibt die Spitze gekippt und gedreht dort. Auch was sonst in einer Gruppe läge, wird dafür herausgeholt
- Läge die Nadel unter dem Sheet, dem Panel oder den Knöpfen, rückt die Karte sie gerade so weit ins Freie (`WorldMap.tsx`)
- Mehrere Organisationen im selben Haus teilen sich ein Zeichen, das den Ort öffnet
- Was sich überlappt, wird eine Gruppe (supercluster): die drei mit den meisten Verbindungen und Aufrufen und die Anzahl. Zeichen und Punkte werden miteinander erst eine, wenn sie sich überlappen, darum rechnet die Karte sie für jede halbe Zoomstufe; Personen und Fotos früher. Mehrere Punkte sind ein etwas größerer ohne Zahl. Ein Punkt unter etwas Größerem ist nicht zu sehen und zählt dort nicht mit. Ein Klick fährt heran, bis sie sich trennt. Liegt alles höchstens 100 m um eine Stelle, kommt es als Liste ins Panel (`AreaPage.tsx`)
- „Alle anzeigen“ zeigt, was in einem Umkreis ist (`src/model/area.ts`), eine gestrichelte Linie zeigt ihn auf der Karte (`mapCircle.ts`). „Danach filtern“ macht daraus einen Filter für alle Ansichten
- Zwei Knöpfe über dem Zoom, beide in `MapOptions.tsx`: „Anzeigen“ sagt, was zu sehen ist (`MapFilter`: Personen, Organisationen je Kategorie, Orte, Fotos, Kartenbilder), „Darstellung“, worauf (`MapOptions`: Karte oder Satellit)

## Bilder von Karten

Das Foto einer Wandertafel, ein Scan, ein Bildschirmfoto oder eine PDF mit einer Karte liegt richtig verortet auf der großen Karte, und auf dem Bild selbst steht der eigene Standort. Beides geht offline.

- Finden (`src/model/sheetFind.ts`): Sieht ein Bild nach einer Karte aus („Landkarte“) oder steht auf einem Foto mit Aufnahmeort viel Text, werden die Namen darauf gelesen und mit denen der echten Karte dort verglichen (`sheetMatch.ts`): Orte, Gipfel, Gewässer und Straßen müssen zueinander liegen wie im Bild. Es zählt nur, wenn das per Zufall seltener als 1 : 10 000 vorkäme. Findet sich am Aufnahmeort nichts, werden bis zu zehn der Namen bei OpenStreetMap gesucht (`/api/geo/find`); das Bild verlässt das Gerät nie
- Ausrichten (`sheetAlign.ts`): Wald, Wasser, Orte und Straßen werden gezeichnet und das Bild so lange verschoben und gekippt, bis seine Farben am besten dazu passen. Alles in `sheet.worker.ts`. An echten Wandertafeln (8 und 13 km breit) lag es im Mittel 20 bis 60 m daneben
- Zuschneiden (`sheetCut.ts`): Auf der großen Karte liegt nur die Karte, ohne Tafel, Fotos, Text, Pfosten und Landschaft: der kleinste Rahmen um die gefundenen Namen, dessen vier Seiten fast durchgehend eine Kante sind und hinter dem es anders aussieht. Eine Legende bleibt, wenn sie im Rahmen steht. Ohne Rahmen bleibt es das ganze Bild. Das Foto selbst wird nie beschnitten
- Gespeichert werden am Eintrag nur die Marker (Stelle im Bild, Stelle in der Welt), der Umriss und, wenn er gefunden wurde, der Rand der Tafel oder des Blatts mit seiner Biegung (`props.sheet`, darin `paper` wie bei [Dokumenten in Fotos](files.md)), außerdem `sheetOff`, wenn sie auf der großen Karte nicht zu sehen sein soll. `sheetFit.ts` rechnet daraus um, in beide Richtungen
- Umriss (`outlineOf`): beliebig viele Punkte. Rechte Winkel bleiben eckig, je flacher ein Winkel, desto runder; sechs Punkte um eine runde Karte sind ein Kreis
- Verzerrung je nach Zahl der Marker: 2 verschieben, drehen, vergrößern; 3 stauchen; 4 gleichen ein schräges Foto aus (mit 2 lag es im Versuch bis 12 % der Breite daneben, mit 4 unter 1 %); mehr biegen es weich, gegen Linse und welliges Papier. Bei Karten von Ländern und der Welt findet `projections.ts` ab 3 Markern heraus, wie die Erde dort flach gemacht wurde (flach, Robinson, Winkel, Mollweide, Peters, flächentreu von oben)
- Ist der Rand der Tafel bekannt (`sheet.paper`), wird das Bild erst gerade und flach gerechnet (`flatWay`), dann reichen zwei Marker. Im Versuch mit einer Karte von 8,6 km Breite lag eine Tafel schräg von der Seite mit zwei Markern 5 m statt 693 m daneben, eine zerknitterte Faltkarte 127 m statt 588 m. Ältere Apps kennen `paper` nicht und rechnen nur mit den Markern
- Den Rand sucht `paperBench(m).findMap` (`src/model/paper.ts`, im Worker) mit denselben Modellen wie bei Dokumenten: Tafeln haben gerade Seiten (`boardOf`), erst wenn das nicht passt, gilt der gewellte Rand eines Blatts. Auf der geraden Tafel wird dann der Rahmen der Karte gesucht (`mapOnBoard`). Was unsicher ist (`isBoard`), wird verworfen; bei 16 öffentlichen Fotos von Tafeln blieben so 10 bis 11 richtige Ränder, der Rest ging den alten Weg (`cutSheet`)
- Von Hand (`src/components/photo/SheetEditor.tsx`): am Aufnahmeort „Auf die Karte legen“ oder „Karte anpassen“. Schritt 1 ist der Umriss, der Rand wird vorgeschlagen; dann kommt Marker für Marker, mit dem geraden Bild neben der Karte, der erste auf Wunsch am Aufnahmeort oder eigenen Standort, ab dem zweiten wird die andere Seite geraten
- PDFs (`src/model/pdfPicture.ts`): eine Seite, von Hand auf die Karte gelegt (`page` und `ratio` in `props.sheet`). Gezeichnet werden nur die Teile, die man sieht, in der Größe, in der man sie sieht, deshalb bleiben Schrift und Linien immer scharf. Geöffnet liegt die Seite da, wie sie gezeichnet ist, und lässt sich bewegen wie eine Karte (`src/components/doc/PdfMap.tsx`); verzerrt ist dort nur der Weg des eigenen Standorts. Gedrehte und frei gezeichnete Pläne brauchen mehr Marker: Am Plan eines Freizeitparks (1 km breit) lag der Standort zwischen den Markern im Mittel 40 m daneben mit 5 Markern, 27 m mit 10, 18 m mit 15; an den Markern selbst stimmt er
- Auf der großen Karte liegt jede gefaltet (`foldedMap.ts`), in der Mitte dessen, was sie zeigt, statt ihres Fotos. Ein Tipp fragt (`SheetPopup.tsx`): Foto anzeigen, über allem ausklappen (dann sind auch Fotos und Personen darunter verdeckt, nur der eigene Standort nicht) oder unter Wegen und Beschriftungen. Der Rahmen wächst an seine Stelle (`mapSheets.ts`), dann übernehmen die Kacheln. Was ausgeklappt ist, merkt sich das Gerät (`openSheets`). „Kartenbilder“ in der Suche unter „Auf der Karte“ blendet alle aus
- Auf der Seite eines Termins liegen die Karten groß da, wie ein Faltplan aus Papier (`openedMap.ts`, `JourneySheet.tsx`), mit Weg, Fotos und Orten darauf: alle, die dort fotografiert wurden, und andere, auf denen sich genug davon verteilt, auch wenn sie auf der großen Karte aus sind. Geht es auf einer vor allem um einen Tag, steht sie dort, sonst vor allen Tagen, je höchstens zwei (`journeySheets.ts`). Auf der Karte daneben liegen sie unter dem Weg
- Gezeichnet wird Kachel für Kachel aus dem Bild (`sheetDraw.ts`, `src/components/sheetTiles.ts`), der Rand ein bis zwei Pixel weich, darunter ein Schatten. Safari zeichnet halb durchsichtige Kacheln zu hell (`bright`). iPhones schließen die Seite, wenn sie zu viel Speicher braucht: Leinwände werden wiederverwendet oder gleich geleert (`free`), Bilder nach 15 Sekunden ohne Gebrauch geschlossen (`sheetPicture.ts`)
- Offline: Die ganzen Bilder bleiben auf dem Gerät (`keepSheets`, höchstens 400 MB und höchstens die Hälfte des Limits für Fotos, die neuesten zuerst; PDFs auch), ebenso die Kacheln darum herum
