# Kontakte – Prototyp

Gemeinsames Beziehungs-Adressbuch: lokal-first (Yjs + IndexedDB), Sync über ein Cloudflare Durable Object, offline-fähige PWA.

## Struktur

- `worker/index.ts` – Cloudflare Worker + Durable Object `AddressBook` (Yjs-Relay ohne Dokument im Speicher, SQLite: `chunks` + `pending`)
- `worker/move.ts` – Umzug des Durable Objects in die EU: Das neue Objekt (`jurisdiction` `eu`) kopiert alle Tabellen aus dem alten, macht nach einem Abbruch dort weiter und zählt erst als fertig, wenn beide Seiten dasselbe enthalten. Das alte Objekt bleibt unverändert und nimmt dann nichts mehr an. `x-data-region` im Kopf jeder Antwort nennt, wo die Daten liegen
- `src/model/schema.ts` – Datenmodell (Feldnamen nach vCard 4.0), Merge-Regeln
- `src/model/ops.ts` – alle Änderungen am Dokument (anlegen, verbinden, Soft-Delete …)
- `src/model/vcard.ts` – vCard-4.0-Export, `src/model/vcardImport.ts` – Import mit Best-Match
- `src/model/carddav.ts` + `worker/carddav.ts` – Kontakte auf dem iPhone (CardDAV, siehe unten)
- `src/model/caldav.ts` + `worker/caldav.ts` – Termine im Kalender auf dem iPhone (CalDAV, siehe unten)
- `src/model/sync.ts` – IndexedDB-Persistenz + WebSocket-Provider
- Social-Media-Vorlagen (Einstellungen → Kategorien → „Vorlagen für Online-Profile“, jede eine eigene Karte): Name + Link mit `%` für den Benutzernamen, z. B. `instagram.com/%`; Dinge der Art `socialService` im Dokument, synchronisiert wie die Kategorien
- `src/model/conflicts.ts` – bei gleichzeitigen Änderungen eines Felds landet der überschriebene Wert in dessen Historie
- `src/components/` – UI (shadcn/ui): Liste (virtualisiert), Graph (Canvas; Layout mit d3-force im Web Worker `graphLayout.worker.ts`), Editoren; Notizen mit CodeMirror (`NoteEditor.tsx`: Cursor der anderen, Markdown fett/kursiv; wo Notizen und Kommentare nur angezeigt werden, ohne die Zeichen: `Markdown.tsx`), wer gerade in welchem Feld ist (`FieldPeople.tsx`)

## Auswahl und Long-Press-Menü

Rechtsklick oder langes Drücken auf eine Person (Liste, Graph, Karten-Pin, Personen an einer Adresse) öffnet ihr Kontextmenü (shadcn/Base UI `ContextMenu`, `src/components/ui/menu.tsx`): Auswählen, Öffnen, Nachricht, Anrufen, E-Mail (`src/components/PersonActions.tsx`). Ein Tipp neben das Menü schließt es nur. Am Computer wählt auch Cmd/Shift-Klick aus. Die Auswahl bleibt beim Wechsel zwischen Liste, Graph und Karte erhalten und steht unten links („3 ausgewählt“, antippen: verbinden oder zusammenführen); unten rechts immer „Neue Person“ (Organisationen kommen über eine Person dazu).

## Orte in Google Maps, Apple Karten, OpenStreetMap

Der Link an einer Adresse (Personen, Organisationen, Termine) und auf der Seite eines Orts öffnet Google Maps; Rechtsklick oder langes Drücken auf Link, Adresse oder kleine Karte zeigt alle drei und „Kopieren“ (`src/components/MapLinks.tsx`). Die Links baut `src/model/mapLinks.ts`: mit Hausnummer wird nach der reinen Postanschrift gesucht, ohne nach Name oder Stadtteil und Ort. OpenStreetMap bekommt eine Nadel, wenn die App die genaue Stelle kennt, sonst eine Suche.

## Orte und Kategorien

Ein **Ort** ist nur eine Adresse oder ein Punkt auf der Karte (`src/model/places.ts`, Seite in `src/components/PlacePage.tsx`). Was dort ist, sind die Organisationen, Personen und Termine mit dieser Adresse; das Café ist eine Organisation, so wie jemand dort wohnt. Seine Seite sammelt sie alle. Jede Hausnummer hat so eine Seite. In der Datenbank steht ein Ort (Art `place`) erst, wenn jemand etwas festhält, das nur ihm gehört:

- `adr`: die Adresse; ihr Wert ist der Name („Alte Post“, „Liegewiese“), der auch ohne Adresse stehen kann
- `geo`: die genaue Stelle („Breite,Länge“), ohne sie gilt die der Adresse. „Verschieben“ setzt sie (ziehen oder tippen), Koordinaten lassen sich auch eintippen
- `note`: Notizen

Eine Adresse gehört zum Ort im selben Haus (`placesAt`) oder zu dem, der beim Namen ausgewählt wurde (`place` am Eintrag, geht auch ohne Adresse). An Personen und Terminen kann sie außerdem eine Organisation meinen („Visited: Café Mokka“, `org` am Eintrag). Name und Adresse werden dabei kopiert: Zieht das Café um, bleibt die Adresse der Person, wie sie war.

**Kategorien** haben die Organisationen („Cafés“, `orgCategory` am Eintrag), mehrere sind möglich, jede mit eigenem Von/Bis (erst Club, dann Sauna; Früheres ist blass und steht hinten). Ein Klick darauf ändert die Zeiten oder zeigt alle Organisationen dieser Kategorie. Das Emoji der ersten ist das Icon der Organisation, solange sie kein Logo hat. Am Ort stehen die Kategorien seiner Organisationen nur zum Lesen.

Was eine **Adresse für eine Person** ist („Lived“, „Born“, „Visited“, „Want to go“), sagt ihr Label. „Person hinzufügen“ an Organisation und Ort fragt nach dem Label und trägt die Adresse bei der Person ein. Umbenennen ändert das Label überall. Die Art daneben sagt, was es bedeutet: Besuchte und gewünschte Orte zählen nicht als Wohnort, gewünschte stehen nicht bei den Personen auf der Karte.

In der App heißen die Kategorien **Labels**. Wofür es eines gibt, steht an ihm (`usedFor`: Personen, Organisationen und Orte, Fotos und Videos, Dateien; ohne Angabe Organisationen), und nur dort wird es angeboten.

Beides ist für alle gleich und unter Einstellungen → Kategorien → „Labels“ zu bearbeiten (Dinge der Art `orgCategory` und `addressLabel` mit Emoji und Name). Das Emoji ist ein Textfeld für ein einziges Zeichen, gezeigt wird es mit den Emojis des Betriebssystems.

Auf der Karte stehen die Organisationen mit ihrem Icon. MapLibre zeichnet sie selbst (`src/components/mapThings.ts`), damit auch Tausende gehen; mehrere im selben Haus teilen sich ein Schild, das den Ort öffnet. Orte, an denen nichts ist, sind kleine Punkte mit ihrem Icon.

## Orte aus Google Maps importieren

Einstellungen → Importieren → „Orte aus Google Maps…“ (`src/components/PlacesImport.tsx`, `src/model/placesImport.ts`) liest den Export von Google Takeout (Produkt „Gespeichert“): die ZIP-Datei oder einzelne CSV-Dateien, eine je Liste. Was dort einen Namen hat, wird eine Organisation mit Link, Notiz und einer Adresse, die auf einen Ort mit dem Punkt zeigt. Ein Pin ohne Namen wird nur ein Ort; er heißt dann wie die Kategorie seiner Liste, weil Orte keine Kategorien haben. Organisationen kommen auch auf das iPhone.

Heißt eine Liste wie eine Kategorie, ist diese vorausgewählt; alle anderen stehen auf „Nicht importieren“, weil das Adressbuch allen gehört. „Went“ und „Want to go“ werden Adressen der eigenen Person („Visited“, „Want to go“): Einträge `adr`, die nur mit Organisation und Ort verbunden sind, ohne Kopie der Adresse. Ab sechs mit demselben Label stehen sie am Kontakt eingeklappt; auf der Karte steht dort nur die Organisation, nicht noch einmal die Person, und auf das iPhone oder in vCards gehen sie nicht (`isPlaceLink` in `ops.ts`). Steht etwas in mehreren Listen, bekommt es mehrere Kategorien. Googles Nummer (`cid`) steht im Link an der Organisation, daran erkennt ein zweiter Import, was schon da ist, und ergänzt nur. Geschrieben wird in Schritten von 200, weil der Server jedes Update in einer Zeile (höchstens 2 MB) speichert; darum geht der Import nur online.

Im Export steht nicht, wo etwas ist. Aus der Nummer lässt sich eine Stelle lesen, die oft auf 200 m stimmt, manchmal aber Kilometer daneben liegt (`src/model/placeLinks.ts`); sie wird mit `rough` am `geo` des Orts gespeichert, auf der Karte blass und gestrichelt gezeichnet und am Ort als „Standort ungefähr“ gezeigt („Stimmt so“ oder Verschieben hebt das auf). Danach sucht das Gerät, von dem importiert wurde, alles bei OpenStreetMap (`src/model/placeQueue.ts`, eine Anfrage pro Sekunde, solange die App offen ist). Übernommen wird nur ein Treffer mit demselben Namen in der Nähe (`src/model/placeFind.ts`); dann bekommt auch die Organisation die Adresse, und was im selben Haus ist, teilt sich einen Ort (`settlePlace`).

Einzelnes kommt über einen geteilten Link aus Google Maps oder Apple Karten: in ein Feld einer Adresse eingefügt oder unter Einstellungen → Importieren → Ort (`src/components/PlaceAdd.tsx`; dort gehen auch Koordinaten, eine Stelle auf der Karte oder ein leerer Ort). In diesem Menü lässt sich alles anlegen, was mit nichts verbunden ist: Person, Organisation, Termin, Ort. Hat der Link einen Namen, wird daraus eine Organisation, und die Adresse einer Person oder eines Termins wird mit ihr verbunden; an einer Organisation füllt er deren eigene Adresse. Kurzen Links folgt der Worker (`worker/placeLink.ts`, nur Google und Apple). Apple nennt Name, Adresse und genaue Stelle, Google nur Name und Adresse, die Stelle kommt dann von OpenStreetMap. Links auf ganze Listen gehen nicht.

## Ungefähre Daten

Jedes Datum (Felder wie Geburtstag oder Todestag, Von und Bis bei Verbindungen und Adressen) wird mit derselben Komponente eingegeben (`src/components/DateInput.tsx`): Tag, Monat und Jahr sind einzelne kleine Felder nur für Ziffern in deutscher Reihenfolge (TT.MM.JJJJ, Tag und Monat mit führender Null: „04.03.1990“); jedes kann leer bleiben. Über dem Monatsfeld steht der Monat in drei Buchstaben („Mär“). Daneben öffnet ein Kalender-Symbol die Datumsauswahl des Browsers für ein genaues Datum. Gespeichert wird ISO 8601 bis zum letzten bekannten Teil („2023“, „2023-10“, „2023-10-04“), ohne Jahr wie in vCard („--10-04“, „--10“); Von und Bis brauchen ein Jahr. Daten ohne Tag oder Monat gehen nicht ans iPhone (das kennt nur ganze Daten oder Tag + Monat).

Dahinter sitzt ein kleines „≈“-Menü: oben ein Verlauf, der zeigt, ab wann etwas sicher begonnen hat (oder vorbei ist), darunter zwei Spalten, „früher (−)“ und „später (+)“, je 1 bis 3 Tage oder 1 bis 2 Wochen (nur mit Tag), 1 bis 9 Monate (nur mit Monat) oder 1 bis 100 Jahre. Das echte Datum liegt höchstens so weit vor bzw. nach dem eingetragenen. Gespeichert mit Vorzeichen, Jahre als Zahl, Monate mit „m“, Tage mit „d“ („+5“, „-5“, „+2/-5“, „+3m“, „+14d“) als `approx` am Feld (Felder einer Person und Verbindungen) bzw. als `startApprox`/`endApprox` an Adressen (`src/model/period.ts`). Ältere Werte ohne Vorzeichen gelten bei Von als „später“ und bei Bis als „früher“. Der Zeitraum zeigt dann die Spanne („2015…2020 – 2015…2022 · bis zu 7 Jahre“, die Länge ist die längste mögliche). Eine Verbindung gilt als vorbei, sobald das eingetragene Bis-Datum erreicht ist; „irgendwann vor jetzt vorbei“ ist also Bis = dieses Jahr mit ≈ −.

## Verwandtschaftsgrad

Sind zwei Personen ausgewählt (oder ihre Verbindung offen), zeigt „Verwandtschaft“, wie sie verwandt sind (`relationOf` in `src/model/kinship.ts`, Anzeige in `src/components/KinshipInfo.tsx`). Grundlage sind nur die Arten der Kategorien: Elternteil/Kind ergeben die Generationen, Geschwister-Verbindungen stehen für gemeinsame Eltern, Paar (nicht beendet) für angeheiratete Verwandte. Gesucht wird der nächste gemeinsame Vorfahre; daraus folgen Name (Elternteil, Enkelkind, Geschwister/Halbgeschwister, Onkel/Tante, Neffe/Nichte, Großonkel …, Cousin/Cousine n. Grades, versetzt) und Grad nach § 1589 BGB (Generationen hoch und wieder runter). Angeheiratet: ein Partner-Schritt (Schwiegerelternteil, Schwiegerkind, Schwager/Schwägerin, Stiefelternteil, Stiefkind, sonst „… (angeheiratet)“). Geht es nur über mehrere Paare oder mit Verwandten auf beiden Seiten, sucht `farWay` den Weg mit den wenigsten Paaren (auch frühere und Eltern eines gemeinsamen Kindes) und zeigt jeden Schritt; dafür gibt es ein Wort (Stiefgeschwister, Schwippschwager/Schwippschwägerin, Gegenschwiegereltern) oder „verschwägert“. Ohne bekannten Weg steht „Cousin/Cousine unbekannten Grades“ da, denn irgendwo haben alle Menschen gemeinsame Vorfahren.

## Relevante Personen

Unter den Verbindungen einer Person steht „Relevante Personen“ (`src/components/RelevantPeople.tsx`, `src/model/together.ts`): alle, mit denen sie etwas gemeinsam hat, ohne mit ihnen verbunden zu sein. Es zählen gemeinsame Organisationen (nicht, wenn sich die Zeiträume sicher nicht überschneiden), Fotos, auf denen beide verknüpft sind, und Termine, bei denen beide waren (ein Termin mit seinen Teilen einmal), jedes gleich viel. Abgeleitet und nirgends gespeichert. Beide Listen sind gleich sortiert: zuerst das aktuelle Paar, dann Familie, dann die mit den meisten Gemeinsamkeiten; bei Verbindungen danach wie bisher die neueste zuerst. Wer zur Familie gehört, hat die Verwandtschaft in der Zeile stehen („Onkel/Tante · 1 Foto“). Der kleine Knopf rechts neben jeder der beiden Überschriften (`src/components/PeopleSortButton.tsx`) sortiert nach Relevanz oder Alphabet, ab- oder aufsteigend; jede Liste merkt sich das für sich, nur auf diesem Gerät.

## Datenumstellungen (Migrationen)

Alle einmaligen Umstellungen alter Daten stehen in einer Liste in `src/model/migrations.ts`, in der Reihenfolge, in der sie laufen. Jeder Schritt hat `needs` (prüft die Daten selbst, keine Versionsnummer) und `run` (darf mehrfach laufen). Der Server führt die Liste beim Start des Durable Objects aus (`checkData` in `worker/index.ts`), mit einem Backup vor jedem Schritt, der etwas zu tun hat. Geladene Backups laufen auf ihrer Kopie auch durch. Die App liest danach nur die aktuellen Felder, ohne Rückfälle auf alte. Neuer Schritt: eigene Datei unter `src/model` (nur relative Imports), hinten in die Liste, `SCHEMA_VERSION` in `schema.ts` erhöhen (große Adressbücher werden nur dann geprüft). Ein Schritt kann raus, wenn kein Adressbuch und kein wichtiges Backup ihn mehr braucht (`since` hilft beim Einschätzen).

## Kategorien (Arten von Verbindungen)

Einstellungen → Kategorien → „Kategorien“ (`src/components/Categories.tsx`, Modell in `categoryOf` in `ops.ts`), jede Kategorie eine Kachel zum Aufklappen. Jede Kategorie hat einen Namen für jetzt („ist zusammen mit“) und optional einen für vorbei („ist Ex von“); vorbei ist eine Verbindung, sobald ihr Bis-Datum erreicht ist (dann im Graphen gestrichelt, gleiche Farbe). Kategorien gelten entweder in beide Richtungen (immer `dir: both`, im Graphen ohne Pfeile) oder sind gerichtet. Eine gerichtete kann eine andere Kategorie als „Umgekehrt“ haben (`reverse`, beide zeigen aufeinander: „ist Elternteil von“ ↔ „ist Kind von“); von der anderen Seite gelesen zeigt die App deren Namen und Farbe. Von/Zu sagt, was an den Enden stehen darf (Personen, Organisationen; leer = alle). Kategorien können eine „Art der Kategorie“ haben (gespeichert als `categoryType`, zwischen Organisationen `part-of`, `umbrella` und `together`, angezeigt als Teil von, Dachorganisation, Lose Organisationsverbindung, siehe Unterorganisationen; zwischen Personen `couple`, `relative`, `sibling`, `parent`, `child`, angezeigt als Paar, Verwandt, Geschwister, Elternteil, Kind; parent/child nur gerichtet, Start ist Elternteil bzw. Kind; mehrere Kategorien dürfen dieselbe Art haben). Der Code richtet sich nach dieser Art, nicht nach Namen oder IDs. Bei ungerichteten Kategorien steht in `fromKinds` und `toKinds` immer dasselbe. Im Verbindungs-Editor wählt man erst die Kategorie, dann die Richtung über den Pfeil zwischen den beiden.

Einstellungen → Aufräumen → „Verwandtschaften“ (`src/components/KinshipCleanup.tsx`, `src/model/kinship.ts`): Verbindungen aus Kategorien der Art `relative` zu Geschwistern (Art `sibling`) oder Elternteil → Kind (Art `parent`/`child`) machen (Vorschlag nach Geburtsjahr und Nachname), und Verbindungen entfernen, die nichts Neues sagen: „verwandt“, wenn schon klar ist, wie (`knownKin`: blutsverwandt oder über ein Paar dazwischen, außer Stiefeltern), und Geschwister, die sich schon aus einem gemeinsamen Elternteil ergeben.

## Online-Profile und ihre Vorlagen

Bei Personen und Organisationen (Eintrag `social`, `src/components/ProfileValue.tsx`): ein Benutzername oder ein Link. Angezeigt werden der Name fett und darunter der Link; ein Tipp auf den Namen bearbeitet, was gespeichert ist. Ein eingefügter Link stellt den Dienst selbst ein. Die Vorlagen (`src/model/profileTemplate.ts`, Einstellungen → Kategorien → Vorlagen für Online-Profile) sind Links, in denen nur benannte Regex-Gruppen Muster sind: `(?<U>…)` Benutzername, `(?<L>…)` Sprache, `%` kurz für den Benutzernamen; alles andere ist normaler Text. So geht dieselbe Vorlage in beide Richtungen. Steht nur ein Name da und die Vorlage hat eine Sprache, liegt deren Code als `lang` am Eintrag (leer heißt `de`). Wikipedia und Wikidata bekommt jedes Adressbuch einmal (`src/model/profileServices.ts`). Aufs iPhone gehen Name und Link; wird der Name dort geändert, ersetzt er den Link.

## Wichtige Daten

Personen und Organisationen haben den Abschnitt „Wichtige Daten“ (`src/components/OwnDates.tsx`, Texte in `src/model/dates.ts`): Geburt, Tod, Hochzeit, Gründung, Auflösung und eigene, in der Reihenfolge, in der sie passiert sind, mit Alter oder „vor … Jahren“. Gespeichert sind sie als Einträge `date`, das Label sagt, welches es ist. Zeiträume von Jobs, Wohnorten und Verbindungen stehen weiter dort. Wer eine Organisation gegründet hat, ist eine Verbindung mit der Rolle „Gründungsmitglied“.

## Fakten

Was man über jemanden weiß, als Satz: „Lea mag Marmelade“. Die Ansicht „Fakten“ und die Seiten von Personen, Organisationen, Orten und Terminen haben dafür ein Feld (`src/components/facts/`), „@“ schlägt Namen vor. Der Satz ist ein Ding der Art `fact` (`src/model/facts.ts`); daneben steht, was darin erkannt wurde: um wen es geht, wer oder was genannt ist, die Haltung (mag, mag nicht, verträgt nicht, wünscht sich, kann) und die Zeit. Das liest zuerst `src/model/factRead.ts` auf dem Gerät, sofort und auch offline, mit den Namen aus dem Adressbuch (`src/model/factNames.ts`). „Ich“ ist, wer schreibt. Danach etikettiert eine KI jeden neuen Satz (`src/model/factAi.ts`, Workers AI, sonst Claude), offline später. In der installierten App kann ein Modell das auf dem Gerät übernehmen (`src/model/factLocal.ts`, siehe KI), dann geht kein Satz in die Cloud.

Die KI schreibt nur den Satz zurück, mit Etiketten an den Wörtern: `[Thomas|person|1] [hat|has] ein [Kind|child] namens [Peter|person]` (`LABELS` in `src/model/aiTasks.ts`: Personen, Organisationen, Orte, Tiere, Dinge, Anlässe, Datum, Uhrzeit, Beruf, Menge, Telefon, Haltungen, Beziehungen …). Wer zu wem gehört, rechnet die App daraus aus (`src/model/factRelations.ts`); übliche Sätze erkennt sie auch ohne KI. Was noch nicht im Adressbuch steht, schlägt sie direkt unter dem Fakt vor (`suggestionsOf` in `facts.ts`): neue Personen, Organisationen und Orte gleich mit ihrer Verbindung, Verbindungen, Adressen, Geburtstage, Telefonnummern und Termine. Angelegt wird erst bei „Ja“, und der Fakt ist dann die Quelle davon (`fact` in `src/model/sources.ts`), an der Person wie an ihrem Vornamen. Jeder Fakt lässt sich auch von Hand als Quelle wählen.

Jeder Fakt soll mit etwas verknüpft sein. Gemeint sind oft auch Menschen ohne Namen: „sein“, „Annas Eltern“, „der Chef“. Verwandte kennt die App aus den Verbindungen, bei gleichen Namen nimmt sie, mit wem man am meisten zu tun hat, sonst fragt sie. Ist nach dem Abschicken etwas offen, geht der Fakt gleich zum Bearbeiten auf (`FactEdit.tsx`): Der Satz bleibt an derselben Stelle (`FactEditor.tsx`, CodeMirror mit denselben Stilen wie die Anzeige, `marks.ts`), darunter stehen die Fragen. Markierte Wörter lassen sich mit Personen, Organisationen, Orten, Terminen und Dingen verknüpfen, ein Fakt auch als Ganzes. Offenes ist gelb, „Verknüpft“ und „Offen“ teilen die Liste.

Zeitangaben liest `src/model/factWhen.ts` und unterstreicht sie wie alles Verknüpfte: „3. Mai 2024“, „seit 2021“, „nächsten Sommer“. Steht das Datum nicht schon in den Wörtern, steht es ganz klein davor, auch bei „Geburt“ oder einem Termin. Nur solche Zeitangaben zählen, ein eigenes Datum hat ein Fakt nicht. Ungenaue werden zu dem Zeitraum, den sie meinen („Anfang 2027“ ist Januar bis März 2027). Ein Tipp öffnet dort den Kalender.

Unter jedem Fakt steht, wann und von wem er eingetragen und wann der Satz zuletzt geändert wurde. Sortiert wird nach Relevanz, Hinzugefügt, Geändert oder Alphabet, überall gleich (`src/model/factOrder.ts`). Relevant ist, was bald ansteht, was dasselbe Thema hat wie etwas, das bald ansteht, wer bei nahen Terminen dabei ist (am meisten, wenn ein Fakt zwei davon nennt), Wünsche vor einem Geburtstag und mit wem man viel zu tun hat. Seiten zeigen die ersten fünf, „Alle zeigen“ führt zur Ansicht „Fakten“, eingegrenzt auf diese Seite.

Was sonst genannt wird, ist ein Ding (Art `topic`, `src/model/topics.ts`). Die Ansicht „Dinge und Themen“ zeigt alle, oben die mit Fotos. Auf ihrer Seite lassen sie sich umbenennen und zusammenlegen, auf Fotos kann man sie markieren. Was für ein Ding es ist (Buch, Hobby), steht bewusst nirgends.

Was ein Fakt vorschlägt, steht darunter, jeder Vorschlag in einer eigenen Zeile mit Ja und Nein: wer oder was gemeint ist mit Bild, Kürzel oder Symbol und was eingetragen würde. Wörter, die noch offen sind, haben eine orange gepunktete Linie. Die orangen Zahlen (`src/model/factNumbers.ts`) sagen, welche Wörter im Satz gemeint sind.

Orte muss niemand extra anlegen (`src/model/factPlaces.ts`): Alles, was in einer Adresse steht (Haus, Straße, Stadtteil, Ort, Kreis, Land), dazu alle Länder und die Bundesländer, ist verknüpfbar und wird im Satz erkannt. Im Fakt steht dafür eine Id wie `adr:locality|DE|Köln`, ein Tipp öffnet die Seite dieses Ortes mit allen, die dort eine Adresse haben, und dort stehen auch die Fakten dazu. Ein Ding oder ein Ort, der nur ein Name ist („Köln“), zählt als derselbe.

Wörter können auch ein Datum meinen (`src/model/factDates.ts`): die Geburt oder Hochzeit von jemandem, jedes andere Datum an Personen, Organisationen und Verbindungen, oder einfach einen Tag oder Zeitraum. „Bis zur Geburt von Anna“ erkennt die App selbst, wenn Annas Geburtstag eingetragen ist. Der Fakt hat dann diese Zeit und folgt ihr, wenn das Datum geändert wird. Bei älteren Fakten schlägt sie es vor, ebenso was am selben Tag war.

Das Feld oben fügt nur hinzu und speichert sofort, auch wenn der Satz mit „?“ endet. Fragen wie „Wer mag Marmelade?“ beantwortet die Suche. Was jemand mag oder nicht mag, liest die App nur für solche Fragen und für die Relevanz mit, zu sehen oder einzustellen ist es bewusst nirgends.

Fakten gehen auch an Fotos, Videos und Dokumenten (dort steht ihre Id als `media:…` im Fakt), an Verbindungen (Fakten, die beide nennen) und an Kategorien. Hat ein Fakt eine Zeit, steht er im Kalender (`src/model/factCalendar.ts`): bis zu sieben Tage an den Tagen, bis zu sechs Monate am Anfang jedes Monats, sonst beim Jahr.

## Termine

Sechste Ansicht (`src/components/Events.tsx`) und Abschnitt „Termine“ bei Personen, Organisationen und Orten (`src/components/EventRow.tsx`): was war und was kommt. Ein Termin ist ein Ding der Art `event` (`src/model/events.ts`, Editor in `src/components/EventEditor.tsx`) mit Name, Beginn, Ende, Ort (dasselbe Feld `adr` wie bei Personen), Notizen, Veranstaltern (`host`) und denen, die da waren (`guest`), je ein Eintrag pro Person oder Organisation. Wer einen Termin anlegt, war nicht automatisch da, sondern tippt auf „Ich war da“. **Subtermine** („Einlass“, ein einzelnes Konzert) sind eigene Termine, die mit einem Haupttermin verknüpft sind (`partOf`, `src/components/SubEvents.tsx`). Ort und Personen gelten vom Haupttermin, solange am Subtermin nichts Eigenes steht. Auch ein Subtermin kann Subtermine haben, die stehen nur bei ihm selbst. Am Haupttermin und in der Liste stehen sie als Zeitleiste je Tag (Uhrzeit, Titel), die Suche findet sie auch einzeln („Teil von …“). Wird der Haupttermin verschoben, bietet die App an, sie mit zu verschieben. Eine Partyreihe hat keinen eigenen Eintrag, der gemeinsame Veranstalter hält sie zusammen.

Beginn und Ende sind Daten wie alle anderen (Angabe `date` mit der Bezeichnung „Beginn“ oder „Ende“, bei Verbindungen genauso; `DATE_LABELS` in `src/model/ops.ts`, frühere Daten wandelt `src/model/uniformDates.ts` einmalig um und lässt den alten Stand in `migrated` stehen). In der Oberfläche sind beide immer da und lassen sich nur leeren. Teile können fehlen, „≈“ geht in Tagen, Wochen, Monaten und Jahren, ein ganzes Datum kann eine Uhrzeit haben („2026-12-22T21:00“, so wie die Uhr vor Ort). Mit Uhrzeit gilt „≈“ in Stunden („+2h/-1h“), und der Termin zeigt „An dem Tag“: die Stunden drumherum mit allem, was sonst noch war (`EventDay.tsx`, mit den Bausteinen aus `src/components/calendar`). Steht beim Ende nur eine Uhrzeit, ergibt sich der Tag aus dem Beginn, auch nach Mitternacht; verschiebt sich der Beginn, wandert das Ende mit. Zusammengeführte Kontakte zählen als der eine, der bleibt. Die Ansicht ist eine Liste, das Neueste oben; eine Markierung zeigt, wo heute liegt, dort geht sie auf, und „Heute“ springt dorthin zurück. Das Suchfeld findet Termine, in denen jedes getippte Wort vorkommt (Name, Ort, Personen, Notizen, Monat). Gelöschte Termine stehen unten in der Ansicht und lassen sich wiederherstellen. Geburtstage und andere „Wichtige Daten“ bleiben am Kontakt.

Zwischen den Terminen stehen die **besonderen Tage** (`src/model/specialDays.ts`), abgeleitet und nirgends gespeichert: Geburtstage, Hochzeits- und Jahrestage (auch aus dem Beginn einer Paar-Verbindung, für beide nur einmal), Todestage, Gründungstage und eigene Daten. Was jedes Jahr wiederkommt, steht zweimal da, das letzte und das nächste Mal, und nur mit bekanntem Tag und Monat; nach Tod, Auflösung oder Trennung nicht mehr. Einmaliges („Umbenannt“) steht dort, wo es war. Der Filter neben der Suche blendet jede Art ein oder aus, „Alles“ und „Nichts“ alle zusammen (`eventsHidden`, nur auf diesem Gerät).

Ein Termin kann einen **Typ** haben (`eventType`: Feiertag, Reise; leer ist ein normaler Termin). Er bestimmt die Farbe; ein Feiertag kann jedes Jahr wiederkommen (`rrule`).

**Ansichten** (`src/components/Calendar.tsx`): Monat, Woche, Tag, Liste und Rückblick. Welche und an welchem Tag steht in `calendar` in `src/state/ui.ts` und gehört zum Weg zurück. Die Bausteine sind die aus dem Kalender zum Ausprobieren (`src/components/calendar`), `calendarItems.ts` sammelt monatsweise ein, was sie zeigen. Termine lassen sich ziehen (Serien nicht), ein Doppelklick legt einen an; bleibt er leer, ist er danach wieder weg. Serientermine stehen an allen Daten, auch an einzelnen, die auf dem iPhone gelöscht wurden.

**Feiertage** (`src/model/holidays.ts`) werden aus Regeln berechnet, für jedes Jahr und ohne etwas zu laden: Deutschland nach Bundesland samt DDR, Österreich, Frankreich, Bräuche und Welttage, jeweils mit den Jahren, in denen sie galten. Wird einer bearbeitet, speichert ein Ding der Art `holiday` nur den Unterschied, für alle Jahre: Name, um wie viele Tage verschoben, Notiz, ausgeblendet (`src/model/ownHolidays.ts`). Eigene Feiertage sind Termine mit diesem Typ.

**Liste** (`src/components/Events.tsx`): Vergangenheit oben, Zukunft unten, sie beginnt bei heute. Jahre kommen beim Scrollen dazu, zurück bis zum ersten Eintrag, voraus 100 Jahre. Damit dabei nichts springt, liegt über der Liste freier Platz, aus dem die neuen Jahre genommen werden. Termine ohne Datum und gelöschte stehen hinter dem Knopf oben links.

**Rückblick** (`src/components/Past.tsx`, `src/model/past.ts`): was in einem Jahr, einem Monat, einer Woche oder an einem Tag war, aus Fotos, Terminen, Verbindungen, Adressen und besonderen Tagen.

## Unterorganisationen

„Volt Berlin gehört zu Volt Deutschland“ ist eine Verbindung wie jede andere, mit einer Kategorie der Art `part-of` (von der anderen Seite gelesen: `umbrella`, „ist Dachorganisation von“). Sie wird einmal gespeichert und steht bei beiden (`src/components/OrgStructure.tsx`, Modell in `src/model/orgTree.ts`). Was die untere ist („Landesverband“, „Tochterfirma“), ist die Rolle der Verbindung, Von und Bis gehen auch. Für alles Lose gibt es „gehört zusammen mit“ (Art `together`); hinzugefügt wird es über „Feld hinzufügen“, und die Gruppe „Weitere Verbindungen zu Organisationen“ steht nur da, wenn es eine gibt. Wer mit einer Unterorganisation verbunden wird, bekommt die Organisationen darüber zum Antippen angeboten, nie still eingetragen. Rollen werden in dieser Reihenfolge vorgeschlagen: aus derselben Organisation, aus denen darüber und darunter, dann alle anderen.

Eine **Abteilung** ist eine Organisation mit der Art „Abteilung“ (`orgKind: department`), die zu einer anderen gehört. Personen haben eine Rolle in der Abteilung, nicht zueinander. Unterorganisationen und Abteilungen stehen in einer gemeinsamen Gruppe; was von beidem es ist, stellt man bei der Verbindung oder bei der Organisation unter „Art“ ein. Bekommt eine Organisation ein Datum „Aufgelöst“, fragt die App, ob die noch laufenden Rollen dort am selben Tag enden sollen; Verbindungen zu anderen Organisationen bleiben.

In der Liste „Experience“ einer Person (`src/components/Experience.tsx`, Modell in `src/model/experience.ts`) steht oben, was zuletzt angefangen hat. Unterorganisationen und Abteilungen stehen mit eigenem Bild und Namen als Zeitstrahl unter der Organisation darüber, sobald die Person mit mindestens zwei davon verbunden ist; in der oberen muss sie selbst nicht sein. Die Gruppe steht dort, wo ihr neuester Eintrag stünde. Ist nur das Ende bekannt, zählt das Ende, ganz ohne Jahr steht es unten.

Einstellungen → Aufräumen → „Organisationen“ (`src/components/OrgCleanup.tsx`, `src/model/orgCleanup.ts`): unklare Verbindungen zwischen Organisationen genauer machen (gehört zu, in welche Richtung, oder gehört zusammen mit), doppelte Verbindungen entfernen (auch „Berlin gehört zu Europa“, wenn das schon über Deutschland gilt) und Organisationen mit gleichem Namen zusammenführen (Rechtsform, Groß-/Kleinschreibung und Punkte zählen nicht).

## Generationen

Namen für Geburtsjahrgänge („Millennials“, 1981–1996) sind Dinge der Art `generation` mit `label`, `fromYear` und `toYear` (`src/model/generations.ts`; ohne `toYear` offen). Sie dürfen sich überschneiden, eine Person kann also zu mehreren gehören. Einstellungen → Kategorien → „Generationen“ (`src/components/Generations.tsx`, auch über „Ansicht“ im Stammbaum und in der Statistik) ändert, löscht und ergänzt sie; Stammbaum, Statistik und Graph richten sich danach. Jedes Adressbuch bekommt die üblichen einmal (`DEFAULT_GENERATIONS`), eine gelöschte bleibt gelöscht.

## Rollen

Die Rolle einer Verbindung ist freier Text. Was dahintersteckt, sagt die **Art der Rolle**; sie steht an der Rolle selbst und gilt für alle, die sie haben: ein Ding der Art `role` mit `label` und `roleType` (`src/model/roles.ts`), zugeordnet über den Namen, Groß- und Kleinschreibung egal. Die Arten sind fest (`ROLE_TYPE_GROUPS`: Leitung, Kontakt, Aufgaben, Beauftragte, Gremien und Ämter); die unter „Leitung“ stehen in der Organisation und im Organigramm oben. Einstellungen → Kategorien → „Rollen“ (`src/components/Roles.tsx`) zeigt alle Rollen von Personen in Organisationen: umbenennen (überall), Art, löschen, neue anlegen. Dieselbe Auswahl steht bei der Verbindung unter der Rolle. Die Kategorie sagt nichts über Leitung; die frühere Kategorie „leitet“ wird einmalig in „ist Mitglied von“ mit der Rolle „Leitung“ umgewandelt (`src/model/leadRoles.ts`).

## Organigramme

Fünfte Ansicht (`src/components/OrgChart.tsx`, Aufbau und Positionen in `src/model/orgChart.ts`): für jede Organisation ohne eine darüber ein Organigramm, sobald sie eine Unterorganisation, eine Abteilung oder jemanden mit einer Leitungsfunktion hat. Jede Organisation ist eine Karte mit ihren Personen (Unterzeile wie in der Liste, ohne die Organisationen des Organigramms, und Rolle, wenn eine bekannt ist), die Leitung oben in einem eigenen Abschnitt; sind es mehr als sechs, stehen die übrigen unter „weitere Personen“. Wer keine eigene Rolle hat und auch in etwas darunter ist, steht auch erst dort. Es geht immer von oben nach unten: Abteilungen und Unterorganisationen stehen nebeneinander unter ihrer Organisation, mehr als sechs ohne etwas darunter in mehreren Reihen. Andere Verbindungen zwischen zwei Organisationen darin sind gestrichelte Linien; alle Linien halten zueinander und zu den Karten denselben Mindestabstand, dafür rücken die Reihen auseinander. Gehört eine Organisation zu mehreren, steht sie einmal da, mit „auch bei …“. Unter „Ansicht“: Personen (an) und Frühere (aus; Aufgelöstes und vergangene Rollen, blass und gestrichelt) und Lose Verbindungen (an). Ein Tipp auf eine Linie öffnet die Verbindung. „Mich finden“ zeigt alle Stellen auf einmal, an denen man vorkommt, und lässt sie kurz aufleuchten. Verschieben und Zoomen wie im Stammbaum (`src/hooks/usePanZoom.ts`). Bei jeder Organisation darin steht „Im Organigramm anschauen“.

## Rechtsform von Organisationen

Bei Organisationen: Rechtsform und gemeinnützig (ja/nein/unbekannt) (`src/components/OrgDetails.tsx`). Die Rechtsform ist ein ELF-Code nach ISO 20275 (Liste der GLEIF, Version 1.6), z. B. `2HBR` für die deutsche GmbH; angeboten werden alle deutschen und die üblichen aus 32 weiteren europäischen Ländern (mit Türkei) und acht US-Bundesstaaten (`src/model/legalForms.ts`), jede mit Kürzel und ausgeschriebenem Namen, Eigenes bleibt als Text stehen. „Keine Rechtsform“ ist `9999`, leer heißt unbekannt. Gemeinnützig ist in Deutschland keine Rechtsform, sondern ein Steuerstatus: eine gGmbH ist als GmbH + gemeinnützig gespeichert und ausgewählt, nur unter dem Namen steht „gGmbH“.

## vCard importieren

Bei jedem Kontakt „Import“ (neben „vCard“), oder für eine ganze Datei Einstellungen → Importieren → vCard-Datei (`src/model/vcardImport.ts`, Dialog in `src/components/VCardImport.tsx`). Jede Karte erscheint wie im Editor, nur mit dem, was noch fehlt (Namen, Telefon, E-Mail, Webseiten, Adressen, Daten, Online-Profile, Notizen, Foto); Werte lassen sich vorher ändern oder weglassen. Oben „Importieren zu“: der beste Treffer (gleiche ID, E-Mail, Telefonnummer oder ähnlicher Name) mit Badge, grün wenn sicher, orange wenn nur ähnlich; antippen wählt einen anderen Kontakt, „neu anlegen“ oder „nicht importieren“. Verbindungen (Firma/Position → Organisation mit Rolle, verwandte Namen → Person, auch Apples Mother/Sister …) stehen wie im Editor, ein Tipp öffnet einen kleinen Dialog für Person und Art der Verbindung. Geschrieben wird erst beim Bestätigen, als normale Änderungen (nur hinzufügen, nichts löschen; ein abweichender Vor- oder Nachname ersetzt nur, wenn man ihn anhakt).

Am Computer geht es auch mit Ziehen (`src/components/ScreenDrop.tsx`, `src/components/PhotoUpload.tsx`, wohin gerade gezogen wird: `src/components/fileDrag.ts`). Auf der offenen Seitenleiste einer Person oder Organisation gilt der Rahmen nur ihr: eine vCard wird zu ihr importiert, ein Bild wird ihr Foto. Überall sonst geht der Rahmen über den ganzen Bildschirm; passt die vCard zu jemandem, stehen der Treffer und „neu anlegen“ nebeneinander zur Auswahl.

Mehrere Karten: jede Karte ist Ja, Nein oder offen (Start), importiert werden nur die mit Ja. Links die Liste mit Zählern, Suche und Filter (Ja/Nein/offen); ein Tipp auf „N Kontakte“ markiert alle als Ja, Nein oder offen, das Symbol einer Zeile schaltet sie um. Am Computer stehen der wischbare Schalter Nein · Offen · Ja und ⌃ ⌄ (auch Pfeiltasten) im Kopf; auf dem Handy öffnet der Titel links die Liste, unten sind drei runde Knöpfe, und Wischen geht zur nächsten oder vorherigen Karte (`src/components/DecisionToggle.tsx`). „N importieren“ fragt mit den Zahlen nach und bietet an, die offenen erst anzuschauen. Beim Import an einem Kontakt aus einer Datei mit mehreren Karten wählt man die passende Karte (beste zuerst) oder importiert alle.

## Statistik

Ganz oben der Speicherplatz (`src/components/StorageCards.tsx`, `src/model/storage.ts`): Datenbank (1 GB je Durable Object im kostenlosen Tarif), Fotos in R2 (10 GB sind kostenlos) und was auf diesem Gerät Platz braucht, immer in der Reihenfolge Kontakte, Fotos, Karte, App.

Dritte Ansicht neben Graph und Karte (`src/components/Dashboard.tsx`, Zahlen aus `src/model/stats.ts` und `src/model/dashboard.ts`): Personen, Organisationen, Verbindungen, Durchschnittsalter; Geburtsjahre, Geburtstage nach Monat und Wochentag (dieses Jahr oder bei Geburt), nächste Geburtstage, beliebteste Vornamen je Generation (Pew Research Center, Alpha/Beta nach McCrindle); Städte und Länder, in denen jemand gewohnt hat (ohne Arbeitsadressen); Verbindungen, Grade der Trennung, was wir wissen, wer beigetragen hat. Oben lässt sich auswählen, worum es geht: alle Personen oder nur die mit einer Person oder Organisation verbundenen (Suche, du zuerst), und welche Arten von Verbindung zählen (eine oder mehrere, `scopeOf` in `stats.ts`). Generationen stehen von neu nach alt. Ein Klick auf eine Säule zeigt die Personen dahinter, jeder Name öffnet die Person in der Seitenleiste, jede Stadt und jedes Land alle, die dort gewohnt haben.

## Stammbäume

Vierte Ansicht neben Graph, Karte und Statistik (`src/components/FamilyTree.tsx`, wer gezeigt wird und die Linien in `src/model/familyTree.ts`, wer wo steht in `src/model/treeArrange.ts`). Eine Familie ist alles, was über Verbindungen der Arten Elternteil/Kind, Geschwister, Verwandt oder Paar (nicht beendet) zusammenhängt, auch ein Paar allein; Ex und Dates zählen nicht dazu (in der Liste alle Nachnamen, oben die drei häufigsten); oben wählt man die Familie (Name aus den häufigsten Nachnamen, die größte zuerst, durchsuchbar nach Familie oder Person). Jede Generation ist eine Zeile, die neueste unten („Generation 0“, darüber −1, −2 …), links stehen die Nummer, das erste und letzte bekannte Geburtsjahr und wie man die Jahrgänge nennt (siehe unten). Generationen richten sich nur nach den Verbindungen, nicht danach, wer am weitesten oben anfängt: Die Summe aller Abstände zwischen Eltern und Kindern wird so klein wie möglich (Network Simplex), damit sie immer eine Zeile auseinander stehen, wenn es geht. Partner und gemeinsame Eltern teilen sich eine Zeile. Partner stehen nebeneinander mit einer Linie (Art und Jahre darüber), Kinder hängen an der Mitte ihrer Eltern; bei Eltern, die nicht alle zusammen sind, an einer Leiste unter ihnen. Geschwister ohne bekannte Eltern bekommen ein gemeinsames „Unbekannt“-Elternteil; Geschwister, bei denen nur einer Eltern hat, hängen gestrichelt an denselben. „Verwandt“ steht nur da, solange nicht klar ist, wie: nach Geburtsjahr und Nachname als Elternteil oder Geschwister vermutet (gestrichelt), sonst eine gestrichelte Linie „verwandt“ in derselben Generation. Lange Namen brechen um, abgeschnitten wird keiner (`src/lib/textWidth.ts`). Zwischen Personen, die nicht Geschwister sind, ist etwas mehr Platz. Unter dem Namen stehen Geburts- und Todesjahr (Daten mit den Labels Geburtstag und Todestag). Ungefähre Von/Bis-Daten stehen mit „≈“ an der Paar-Linie. Die Reihenfolge in jeder Zeile wird so gewählt, dass sich möglichst wenige Linien kreuzen und die Wege kurz sind. Linien verschiedener Eltern liegen nie aufeinander; geht eine über mehrere Generationen, bekommt sie in den Zeilen dazwischen einen eigenen Platz neben den Personen. Geschwister teilen sich eine Linie; Halbgeschwister bekommen eigene, die nicht aufeinander liegen. Alle Linien haben dieselbe deckende Farbe (`--tree-line`), damit sie an Verbindungsstellen durchgehend aussehen. Ein Klick auf eine Linie öffnet die Verbindung, ein Klick auf „Unbekannt“ (nur ohne die wahrscheinlichen Verwandten) fügt das Elternteil hinzu (schon mit den Kindern verbunden). Die ausgewählte Verbindung ist pink, mit beiden Personen.

Ist eine Person offen oder ausgewählt, treten alle anderen etwas zurück, außer Eltern, Geschwistern, Kindern und Partnern; bei mehreren Ausgewählten bleibt der Weg zwischen ihnen stehen und wird blau (`src/model/treeWay.ts`).

Sind drei oder mehr Personen alle miteinander zusammen, stehen sie um eine gemeinsame Mitte (`circlesIn` in `familyTree.ts`, `aroundMiddle` in `treeArrange.ts`): die erste links, die letzte rechts und etwas tiefer, die anderen darüber, niemand genau über der Mitte. Ihre Linien laufen dort in einer ausgefüllten Form zusammen, rund nur zwischen den Partnern. Unten ist sie gerade, gemeinsame Kinder hängen daran wie an der Linie eines Paars und gehören sichtbar nicht dazu. Jede Linie öffnet eine andere der Verbindungen. Weitere Partner stehen daneben; fehlt bei dreien eine der Verbindungen, stehen sie in einer Reihe.

Wo sich Linien kreuzen, die nichts miteinander zu tun haben, macht die waagerechte einen kleinen weichen Bogen über die andere (`addHops`), wenn dort Platz ist.

Ändert sich etwas, bewegen sich Personen und Linien an ihren neuen Platz (`src/components/useTreeMotion.ts`); die bisherige Reihenfolge bleibt, solange eine neue nicht deutlich besser ist, und die meisten bleiben auf dem Bildschirm stehen. Eltern, Geschwister, Partner und Kinder kommen per Rechtsklick oder langem Drücken auf eine Person dazu (`src/components/TreeAdd.tsx`, `src/model/relatives.ts`): eine neue Person oder jemand aus dem Adressbuch, die Verbindungen stehen dann schon. Im Menü steht, wie viele es schon gibt (aktuelle Partner; Geschwister mit mindestens einem gemeinsamen Elternteil); Grenzen gibt es keine, auch ein drittes Elternteil geht.

Stiefeltern (auch Adoptiv- und Pflegeeltern) werden nie eingetragen: Wer mit einem Elternteil zusammen ist, ohne selbst als Elternteil eingetragen zu sein, bekommt eine gestrichelte Linie zum Kind. Sie verschiebt niemanden: Kinder stehen immer unter ihren Eltern.

Unter „Ansicht“: vergangene Paare (Ex, geschieden; gestrichelt) und Dates (Paar-Kategorien mit „date“ im Namen, z. B. „datet“/„hat gedatet“; gepunktet) dazuschalten, beides aus, sowie die Stiefeltern und das Hervorheben naher Verwandter bei einer Auswahl (beide an; wie blass die anderen werden, steht als `--tree-far` in `src/index.css`). Verschieben mit Ziehen (mit dem Finger gleitet es nach), Mausrad oder zwei Fingern, Zoomen mit Ctrl/Cmd + Mausrad, Pinch auf Trackpad oder Touchscreen, Doppeltipp oder Doppelklick neben Personen (näher), Tipp mit zwei Fingern (weiter weg) oder den Knöpfen rechts. Bei jeder Person in einer Familie steht über den Verbindungen „Person im Stammbaum anschauen“ (mit Familie und Generation); das öffnet die Ansicht bei ihrer Familie und fährt zu ihr.

„Exportieren“ speichert die ganze Familie so, wie sie gerade gezeichnet ist (ohne Auswahl), mit etwa zwei Personen Rand: als PDF auf einer A4-Seite (auch mit hohem Kontrast: alles schwarz auf weiß, nur Fotos farbig), JPG hell oder JPG dunkel (`src/treeExport/`). `scene.ts` macht aus dem Layout eine Liste von Formen, `image.ts` malt sie auf ein Canvas, `pdf.ts` schreibt sie mit pdfkit (erst dann geladen): Linien und Schrift bleiben Vektoren und Text, nur Fotos sind Bilder (und Namen in Schriften, die Geist nicht hat). Das PDF ist für Screenreader getaggt: je Generation eine Überschrift, darunter jede Person mit Eltern und Partnern. Wer im Stammbaum etwas am Aussehen ändert (`FamilyTree.tsx`), ändert es auch in `scene.ts`.

Eine neue Verbindung zwischen zwei Personen hat erst keine Art (`unset`, „Art der Verbindung wählen…“) und zählt so lange nirgends. Bei Paaren, auch vergangenen, stehen auf der Verbindung die gemeinsamen Kinder; ein dort hinzugefügtes Kind bekommt beide als Eltern (`src/components/CoupleChildren.tsx`).

## Aufrufe und Änderungen

Ganz unten auf jeder Seite (Person, Organisation, Ort, Termin, Verbindung, Foto) steht, wie oft sie geöffnet und geändert wurde; ein Klick zeigt, von wem (`src/components/Usage.tsx`, `src/model/usage.ts`). Ein Aufruf zählt nach einer Sekunde. Aufrufe liegen in einer eigenen Tabelle auf dem Server (`worker/usage.ts`), offline gezählte kommen später dazu, jede Lieferung nur einmal. Änderungen stehen schon im Dokument (Verlauf jeder Angabe), nur die an Fotos zählt der Server. „Relevant für dich“ (Liste, Alben) sortiert nach eigenen Aufrufen plus eigenen Änderungen.

## Aufteilung der App

Der große Bereich zeigt eine Ansicht. In Zeichnungen (Karte, Graph, Stammbäume, Organigramme) steht, was man öffnet, im Panel daneben. In allen anderen öffnet es sich groß als Seite über der Ansicht (`src/components/PageView.tsx`), und das Panel kommt nur kurz zum Bearbeiten. Der große Bereich und das Panel haben je einen eigenen Weg zurück und vor (`go`/`goBack`/`goForward` und `navigate`/`back`/`forward` in `src/state/ui.ts`); ein Wechsel der Ansicht ist ein Schritt. Neben der Karte steht auf Wunsch die Liste aller Orte (`src/components/PlacesList.tsx`).

Die Seite eines Termins (`src/components/EventPage.tsx`) zeigt alles aus seiner Zeit und seinem Gebiet Tag für Tag neben einer Karte mit dem Weg; die Karte folgt dem Tag, den man gerade liest. Was dazugehört, sagt `src/model/journey.ts`: Fotos, Subtermine, andere Termine, besuchte Orte und Notizen eines Tages (`day` an der Notiz). Ein Tag endet in der längsten Pause der Nacht, nicht um Mitternacht. Das Gebiet folgt daraus, wie genau die Adresse ist (`src/model/eventArea.ts`): ein Land, eine Stadt mit Umgebung oder 5 km um ein Haus; `radius` an der Adresse („Umkreis“) legt es anders fest.

## Sheet und App-Zustand

Was rechts (Computer) bzw. im Sheet (Handy) offen ist, liegt über Graph, Karte, Statistik oder Liste; die bleiben darunter, wie sie sind. Auf dem Handy ist es ein ziehbares Sheet (shadcn `Drawer` auf Base UI, `src/components/ui/drawer.tsx`) mit drei Höhen (nur Kopf, halb, ganz), Ecken konzentrisch zu den runden Kopf-Knöpfen; „Neue Person“ sitzt über dem eingeklappten Sheet; durch Ziehen verschwindet es nie, nur mit dem X. Der Kopf (`src/components/SheetNav.tsx`): links Schließen oder, wenn es einen Schritt zurück gibt, Zurück (lange drücken oder Rechtsklick: Liste aller Schritte, unten „Schließen“), Mitte der Titel, rechts „Bearbeiten“: Personen und Organisationen sieht man erst an (`src/hooks/useEditing.ts`), neue sind gleich zum Bearbeiten offen. Jeder Klick auf eine Person (Liste, Graph, Karte) ist ein neuer Schritt; Schließen vergisst den Weg. Ein Tipp auf die kleine Karte eines Orts schiebt das Sheet nach unten und fährt die große Karte dorthin.

Ausgewählte Personen (Auswahl) haben überall einen blauen Kreis um ihr Bild (`ThingAvatar`), in der Statistik um den Namen, nur nicht dort, wo die Ausgewählten selbst aufgelistet sind. Rechtsklick oder langes Drücken öffnet überall das Menü der Person (`PersonMenus`, alles mit `data-person-menu`), auch zum Aus- und Abwählen. Mit der Maus endet die Auswahl beim nächsten einfachen Klick auf jemanden oder ins Leere, mit dem Finger erst, wenn man sie aufhebt.

Wo man in der App ist (Ansicht, Weg des Sheets, Auswahl, Filter, Kamera von Karte, Graph, Stammbaum und Organigramm, gewählte Familie und Organisation, Scrollposition von Statistik und Liste), steht in einem eigenen Store (Zustand, `src/state/ui.ts`), nur auf dem Gerät (localStorage `ui`), getrennt vom Adressbuch und nicht synchronisiert. Nach Neuladen oder Update ist alles wieder da.

## Karte

Mit Netz eine richtige Karte: Vektorkacheln von OpenFreeMap (OpenStreetMap, ohne Schlüssel) in eigenen Farben (Vorbild: die Karte im Adventskalender), hell und dunkel, mit Hügeln (Höhen von Mapterhorn, `src/model/hills.ts`) und 3D-Gebäuden (Knopf „3D“ kippt sie); Satellit als Schalter (MapTiler, nur online). Weit herausgezoomt ein Globus aus Daten in der App (`src/model/world.json`, Natural Earth 1:50m), der auch ganz ohne Netz da ist. Aussehen: `src/components/mapStyle.ts`, gemeinsamer Einstieg für alle Karten: `src/components/mapEngine.ts`.

Kacheln bleiben auf dem Gerät (`src/model/tiles.ts`, IndexedDB `map-tiles`), verkleinert auf das, was gezeichnet wird (`tileSlim.ts`, etwa 40 % des Originals), Höhen ebenso:
- höchstens 150 MB. Alle Zoomstufen (4 bis 14) um einen Ort sind zusammen etwa 1,2 MB, nahe Orte teilen sich das meiste
- was bleibt, entscheidet eine Zahl je Kachel: wie viele Personen, Organisationen, Orte und Fotos darin sind und wie oft sie angesehen wurde (halbiert sich alle 45 Tage). Ist das Budget voll, geht die unwichtigste
- was gebraucht wird, holt das Gerät im Hintergrund vorab, höchstens 40 MB am Tag
- fehlt offline eine Kachel, wird die nächstgröbere vergrößert gezeichnet

Umrisse und Stellen von Adressen (Land, Ort, Straße, Haus) kommen von OpenStreetMap über den Worker (`/api/geo/place` = Nominatim, `/api/geo/overpass`), vereinfacht in `geoFetch.ts`. Sie sind ein Cache, nicht im Dokument: Tabelle `geo` im Durable Object, jedes Gerät lädt alles in IndexedDB (`geoCache.ts`). Neue Adressen werden automatisch gesucht; alle auf einmal: Einstellungen → Importieren → „Adressen auf die Karte setzen“.

Personen (rund) und Organisationen (eckig, mit Logo) stehen an jeder ihrer Adressen; bei Organisationen heißen sie „Standorte“ (dasselbe Feld `adr`, eigene Label-Vorschläge wie Headquarter oder Geschäftsstelle in `src/model/fields.ts`). Fotos stehen als kleine Abzüge dort, wo sie aufgenommen wurden. Was sich überlappt, egal was, wird eine Gruppe: die drei mit den meisten Verbindungen und Aufrufen und die Anzahl (`mapThings.ts`, supercluster); Fotos darin als winzige schräge Abzüge im eigenen Format. Ein Klick fährt heran, bis sie sich trennt; liegt alles höchstens 100 m um eine Stelle, kommt es stattdessen als Liste ins Panel (`AreaPage.tsx`). Rechtsklick oder langes Drücken → „Alle anzeigen“ geht bei jeder Gruppe. Die Liste zeigt, was in einem Umkreis ist (`src/model/area.ts`); „Danach filtern“ macht daraus einen Filter, der in allen Ansichten gilt. Was zu sehen ist (Personen, Organisationen je Kategorie, Orte, Fotos, Satellit), wählt man im Filter (`MapOptions.tsx`).

### Bilder von Karten

Das Foto einer Wandertafel, ein Scan, ein Bildschirmfoto oder eine PDF mit einer Karte liegt richtig verortet auf der großen Karte, und auf dem Bild selbst steht der eigene Standort. Beides geht offline.

- Finden (`src/model/sheetFind.ts`): Sieht ein Bild nach einer Karte aus („Landkarte“) oder steht auf einem Foto mit Aufnahmeort viel Text, werden die Namen darauf gelesen und mit denen der echten Karte dort verglichen (`sheetMatch.ts`): Orte, Gipfel, Gewässer und Straßen müssen zueinander liegen wie im Bild. Es zählt nur, wenn das per Zufall seltener als 1 : 10 000 vorkäme. Findet sich am Aufnahmeort nichts, werden bis zu zehn der Namen bei OpenStreetMap gesucht (`/api/geo/find`); das Bild verlässt das Gerät nie
- Ausrichten (`sheetAlign.ts`): Wald, Wasser, Orte und Straßen werden gezeichnet und das Bild so lange verschoben und gekippt, bis seine Farben am besten dazu passen. Alles in `sheet.worker.ts`. An echten Wandertafeln (8 und 13 km breit) lag es im Mittel 20 bis 60 m daneben
- Zuschneiden (`sheetCut.ts`): Auf der großen Karte liegt nur die Karte, ohne Tafel, Fotos, Text, Pfosten und Landschaft: der kleinste Rahmen um die gefundenen Namen, dessen vier Seiten fast durchgehend eine Kante sind und hinter dem es anders aussieht. Eine Legende bleibt, wenn sie im Rahmen steht. Ohne Rahmen bleibt es das ganze Bild. Das Foto selbst wird nie beschnitten
- Gespeichert werden am Eintrag nur die Marker (Stelle im Bild, Stelle in der Welt) und der Umriss (`props.sheet`), außerdem `sheetOff`, wenn sie auf der großen Karte nicht zu sehen sein soll. `sheetFit.ts` rechnet daraus um, in beide Richtungen
- Umriss (`outlineOf`): beliebig viele Punkte. Rechte Winkel bleiben eckig, je flacher ein Winkel, desto runder; sechs Punkte um eine runde Karte sind ein Kreis
- Verzerrung je nach Zahl der Marker: 2 verschieben, drehen, vergrößern; 3 stauchen; 4 gleichen ein schräges Foto aus (mit 2 lag es im Versuch bis 12 % der Breite daneben, mit 4 unter 1 %); mehr biegen es weich, gegen Linse und welliges Papier. Bei Karten von Ländern und der Welt findet `projections.ts` ab 3 Markern heraus, wie die Erde dort flach gemacht wurde (flach, Robinson, Winkel, Mollweide, Peters, flächentreu von oben)
- Von Hand (`src/components/photo/SheetEditor.tsx`): am Aufnahmeort „Auf die Karte legen“ oder „Karte anpassen“. Schritt 1 ist der Umriss, der Rand wird vorgeschlagen (`cutSheet`); dann kommt Marker für Marker, der erste auf Wunsch am Aufnahmeort oder eigenen Standort, ab dem zweiten wird die andere Seite geraten
- PDFs (`src/model/pdfPicture.ts`): eine Seite, von Hand auf die Karte gelegt (`page` und `ratio` in `props.sheet`). Gezeichnet werden nur die Teile, die man sieht, in der Größe, in der man sie sieht, deshalb bleiben Schrift und Linien immer scharf. Geöffnet liegt die Seite da, wie sie gezeichnet ist, und lässt sich bewegen wie eine Karte (`src/components/doc/PdfMap.tsx`); verzerrt ist dort nur der Weg des eigenen Standorts. Gedrehte und frei gezeichnete Pläne brauchen mehr Marker: Am Plan eines Freizeitparks (1 km breit) lag der Standort zwischen den Markern im Mittel 40 m daneben mit 5 Markern, 27 m mit 10, 18 m mit 15; an den Markern selbst stimmt er
- Auf der großen Karte liegt jede gefaltet (`foldedMap.ts`), in der Mitte dessen, was sie zeigt, statt ihres Fotos. Ein Tipp fragt (`SheetPopup.tsx`): Foto anzeigen, über allem ausklappen (dann sind auch Fotos und Personen darunter verdeckt, nur der eigene Standort nicht) oder unter Wegen und Beschriftungen. Der Rahmen wächst an seine Stelle (`mapSheets.ts`), dann übernehmen die Kacheln. Was ausgeklappt ist, merkt sich das Gerät (`openSheets`). „Kartenbilder“ im Filter blendet alle aus
- Auf der Seite eines Termins liegen die Karten groß da, wie ein Faltplan aus Papier (`openedMap.ts`, `JourneySheet.tsx`), mit Weg, Fotos und Orten darauf: alle, die dort fotografiert wurden, und andere, auf denen sich genug davon verteilt, auch wenn sie auf der großen Karte aus sind. Geht es auf einer vor allem um einen Tag, steht sie dort, sonst vor allen Tagen, je höchstens zwei (`journeySheets.ts`). Auf der Karte daneben liegen sie unter dem Weg
- Gezeichnet wird Kachel für Kachel aus dem Bild (`sheetDraw.ts`, `src/components/sheetTiles.ts`), der Rand ein bis zwei Pixel weich, darunter ein Schatten. Safari zeichnet halb durchsichtige Kacheln zu hell (`bright`). iPhones schließen die Seite, wenn sie zu viel Speicher braucht: Leinwände werden wiederverwendet oder gleich geleert (`free`), Bilder nach 15 Sekunden ohne Gebrauch geschlossen (`sheetPicture.ts`)
- Offline: Die ganzen Bilder bleiben auf dem Gerät (`keepSheets`, höchstens 400 MB, die neuesten zuerst; PDFs auch), ebenso die Kacheln darum herum

## Fotos und Dateien

Eine Bibliothek für alle Bilder und Dateien (`src/model/media.ts`); das Profilbild ist nur ein Ausschnitt aus einem Bild darin (`profilePhoto.ts`). Bilder aus der Zeit davor zieht der Server beim ersten Start um und verknüpft sie mit ihren Personen.

- Dateien liegen im R2-Bucket `contacts-media` (EU), die ID ist der Dateiname; Name, Angaben und Verbindungen in eigenen Tabellen im Durable Object (`worker/media.ts`), nicht im Yjs-Dokument
- zuerst geht das Original hoch (ab 16 MB in Teilen, wird fortgesetzt), dann macht der Server Vorschaubilder mit 64, 400 und 1600 px (WebP, Cloudflare Images). Was er nicht lesen kann (RAW, über 20 MB), macht der Browser. Fehlt trotzdem eine Vorschau oder die Bildgröße, holt das nächste Gerät, das die Datei lesen kann, es nach (`mend` in `mediaStore.ts`)
- Geräte laden nur Vorschaubilder; das Original erst beim Hineinzoomen oder Laden. Hinzufügen und Ändern gehen offline, gesendet wird später (`mediaStore.ts`)
- Was mit neuen Fotos noch passiert (hochladen, Personen finden, Gesichter vergleichen, Inhalt und Text erkennen, Karten positionieren), zeigt ein kleiner Knopf neben „Hinzufügen“ und beim offenen Foto, solange etwas aussteht (`src/components/photo/Steps.tsx`). Der Fortschritt des Hochladens zählt nicht als Änderung der Bibliothek (`useUpload`), sonst würden alle Ansichten mehrmals pro Sekunde neu berechnet
- dieselbe Datei gibt es nur einmal (Prüfsumme). Gelöschtes bleibt 30 Tage im Papierkorb. Jeden Tag eine Kopie aller Angaben nach `backup/media/`
- Videos (`src/model/video.ts`, `src/components/photo/VideoSlide.tsx`): Das Original bleibt, wie es ist. Der Browser macht daraus ein Vorschaubild und eine kleine Fassung (`stream/<id>`: 720p, H.264, rund 15 MB je Minute) mit der Video-Hardware des Geräts (WebCodecs über Mediabunny), auf dem Server rechnet nichts. Abgespielt wird direkt aus R2, geladen nur, was man ansieht, und man kann überall hinspringen; dafür braucht es Internet. Gibt es die kleine Fassung noch nicht, läuft das Original. Was das hochladende Gerät nicht kann (am Handy ab 5 Minuten), holt der nächste Computer nach (`mendVideos` in `mediaStore.ts`). Länger als 40 Minuten: nur das Original. Ein Video zählt für Gemeinsamkeiten wie ein Foto
- Personen in Videos (`src/model/videoFaces.ts`): Jede Sekunde wird ein Bild angesehen, fast gleiche werden übersprungen. Jede Person steht einmal im Ergebnis, dort, wo man sie am besten sieht. Gespeichert werden an der Stelle im Bild auch Sekunde (`at`) und Nummer des Bildes (`frame`), die Bilder selbst nicht. Unter dem Video steht eine Reihe mit allen Gesichtern, die ohne Namen haben ein Plus. Ein Klick springt zu dem Bild, dort kann man benennen oder „Kein Gesicht“ wählen. Gesucht wird nur auf dem Gerät: am Computer in allen Videos nach und nach, am iPhone und iPad in kurzen und in denen, die man öffnet
- Verbindungen zu Personen, Organisationen und Orten mit oder ohne Stelle im Bild (Kreis bei Personen, sonst Rechteck, in Prozent). Gesichter findet MediaPipe auf dem Gerät und schlägt nur die Stelle vor (`src/model/faces.ts`): erst Gesichter, dann ganze Personen; wer kein Gesicht zeigt (Profil, von hinten), bekommt den Kreis über die Körperhaltung. „Kein Gesicht“ gilt für immer. Findet eine neue Fassung mehr (`FACES_VERSION`), wird jedes Bild einmal neu angesehen. Gesucht wird neben der Seite (`faces.worker.ts`) gleich nach dem Hochladen, beim Öffnen und am Computer nach und nach in allen übrigen Bildern, solange niemand etwas tut (`faceScan.ts`); „Personen auf Fotos finden“ im Menü geht alle noch einmal durch, zuerst die nie angesehenen, dann die mit der ältesten Fassung und dem ältesten Datum (`facesAt`). Das Profilbild ist immer ein Ausschnitt um das Gesicht mit etwas Luft (`FACE_AIR`); wird es gefunden, markiert oder verschoben, wird neu ausgeschnitten (`faceOf.ts`, `profilePhoto.ts`), das Foto selbst bleibt, wie es ist. Welches Foto es ist, wählt die App selbst (`choicesFor` in `profilePhoto.ts`): Jedes benannte Gesicht bekommt auf dem Gerät eine Zahl von 0 bis 100 (`faceLook.ts`, MediaPipe Face Landmarker: frontal, freundlich, Augen offen, Licht, Schärfe, Größe, Abzug für Sonnenbrillen), dazu zählt, wie neu das Foto ist. Gespeichert wird nur die Zahl (`looks`). „Als Profilbild“ legt eins fest, bis es freigegeben oder gelöscht wird; Hochladen allein tut das nicht. Wer manchmal ganz anders aussieht (Drag, Maske), ist dort unter einem seiner Spitznamen: Am Foto, an Terminen und an Verbindungen steht bei jeder Person ein freiwilliges Feld dafür (`NicknameField.tsx`, gespeichert wird die Nummer des Spitznamens als `as`, bei Verbindungen `asFrom`/`asTo`, gelesen mit `nickOf`). Leer heißt wie immer. Fotos unter Spitznamen (`identities.ts`) sind auf der Personenseite umschaltbar. Wer es sein könnte, steht in der Suche am Kreis oben (`whoOnIt.ts`), nie schon am Gesicht
- Wer es gemacht hat, steht in den Angaben unter „Erstellt von“ (`madeBy`, mehrere Personen oder Organisationen), bei Fotos, Videos und allen anderen Dateien. Beim Hinzufügen ist es, wer hinzufügt; bei Bildern aus Online-Profilen und vCards bleibt es leer, ebenso bei allem von früher. In der Suche ist beides getrennt (`role` am Filter): „Mit Anna“ ist alles, worauf sie zu sehen ist, „Von Anna“, was sie gemacht hat, „Anna“ beides; umschalten lässt es sich am Namen im Suchfeld. Album und Personenseite zeigen nur, worauf jemand zu sehen ist
- Wiedererkennen (`src/model/faceMatch.ts`, `facePrint.ts`): Jedes Gerät vergleicht Gesichter mit denen, die schon einen Namen haben (Modell SFace, Apache 2.0, über onnxruntime-web). Ähnliche Personen stehen in der Suche oben, in „Unbenannt“ stehen gleiche Gesichter nebeneinander. Die Merkmale liegen nur auf dem Gerät (IndexedDB `faceprints`), gehen nie an den Server und verschwinden beim Abmelden. Läuft auf Computern, iPhone und iPad, nicht auf Android; am Handy nur für geöffnete, eigene neue und wenige benannte Fotos
- Ansicht in `src/components/photo/`: Raster (gefüllt oder ganze Bilder), Alben als Einstieg („Alle“, „Ohne Zuordnung“, „Unbenannt“, dann Personen und Organisationen), einzelnes Bild mit Angaben
- Am Handy verhält sich das offene Bild wie in Apples Fotos-App (`PhotoViewer.tsx`): Hochwischen schiebt es nach oben, wo es die Breite füllt, und holt die Angaben darunter hervor, beides unter dem Finger; beim Loslassen entscheidet, wohin der Schwung geführt hätte. Bild und Angaben sind dann eine Seite zum Scrollen, zur Seite wischen blättert weiter. Herunterziehen, ein Tipp auf das Bild oder ⓘ zeigt wieder das ganze Bild; vom ganzen Bild aus schließt Herunterziehen es
- Teilen oder Laden (`share.ts`), nie beides, nur an einer Stelle: am Handy und in der installierten App das Menü des Geräts, sonst im Browser Laden in einem neuen Tab. Kann die installierte App nicht teilen, gibt es keins von beiden (aus einem Download käme man dort nicht zurück)
- Drehen (am Handy unten am offenen Bild, sonst unter „…“): Datei, Vorschauen und alle Stellen im Bild bleiben, wie sie sind; gespeichert wird nur `edits.turn` am Eintrag. `mediaStore.ts` gibt Bilder und Stellen gedreht heraus und rechnet Änderungen zurück (`asShown`, `asStored` in `media.ts`), der Rest der App merkt davon nichts. Weitere Bearbeitungen (Helligkeit …) gehören auch in `edits`. Nach dem Drehen wird noch einmal nach Gesichtern gesucht. „Laden“ gibt das Original.
- „Unbenannt“: Stellen, an denen jemand oder etwas ist, aber noch nicht wer oder was (`src/model/unnamed.ts`): von Hand markiert (Verbindung mit leerem `thing`) oder ein gefundenes Gesicht. Mit einem Namen verschwinden sie dort

## Was auf Fotos ist

Bilder und Dateien haben Labels, wenige und dieselben wie Orte und Personen (Dinge der Art `orgCategory`, siehe „Orte und Kategorien“; `usedFor` sagt, wofür es eines gibt). Alles davon macht das Gerät selbst, kein Bild geht dafür irgendwohin (`src/model/photoLook.ts`, Worker `seeing.worker.ts`):

- Von selbst (`src/model/mediaLabels.ts`): Drinnen/Draußen, Tag/Nacht, Natur/Stadt, Menschen, Porträt, Gruppenfoto, Dokument, Quittung, Poster und die Farben. ViTamin-S (MIT, 22 MB) macht aus einem Bild 384 Zahlen, verglichen mit den Fragen in `src/model/photoGroups.json`; was unsicher ist, bekommt kein Label. Porträt (ein großer Kopf) und Gruppenfoto (ab drei) kommen aus den gefundenen Gesichtern, Quittung aus Summe und Preisen im Text. Neue Fragen: Datei ändern, `scripts/photo-words.py` laufen lassen, `LOOK_VERSION` hochzählen
- Jedes Label weiß, von wem es ist: von Hand (`labels`), von einem Modell, einem Algorithmus oder über die API (`by`). Am Foto sagt es ein Tipp darauf. Was von Hand dazukam oder wegkam (`labelsOff`), bleibt auch nach einem neuen Durchlauf
- Alle neu: Einstellungen, „Labels neu vergeben“ (`seeAll` in `faceScan.ts`). Neue Bilder kommen von selbst dran: eigene gleich, alle übrigen am Computer nebenbei. Ein Handy lädt von selbst nur das Modell für Text
- Hauptfarben (`src/model/photoColors.ts`): höchstens fünf, mit Anteil, als Hex (`colors`); hinter einem steilen Abfall wird abgeschnitten. Die Namen (Gelb, Grün, …) werden daraus beim Lesen gemacht. SVGs werden dafür gezeichnet. Die Suche findet `#fc0` und `ffcc00` samt fast gleichen Farben, und „gelb“ über das Label
- Ähnlich wie der Text: Wörter ohne Label („Hund“, „Strand“) werden mit den 384 Zahlen des Bildes verglichen (`src/model/photoMeaning.ts`, Wörter in `scripts/photo-words.txt`). Es steht nirgends am Foto. Gemessen an 2200 Fotos (COCO): 83 von 100 Treffern stimmen
- Text: PP-OCRv6 tiny (Apache 2.0, 6 MB, `ocr.ts`), gespeichert bei den Texten der Dateien (`mediaText.ts`)
- Aufnahmeort: Hat ein Foto keinen, wird der eines anderen vorgeschlagen, das höchstens eine Stunde davor oder danach entstand oder fast gleich aussieht (`placeHint`). Übernommen wird er nur mit einem Klick

## Dokumente, Tabellen und Quellen

Die Ansicht „Dateien“ (`src/components/doc/`, `src/model/documents.ts`) zeigt alles in der Mediathek an einem Ort: Fotos, Videos, PDFs, Tabellen, Texte, Aufnahmen, andere Dateien; der Filter blendet Dateitypen aus. Was man öffnet, liegt als eigener Schritt über der Ansicht, aus der man kommt (`show` in `src/state/ui.ts`); „Zurück“ führt dorthin, „Vor“ wieder hinein. Was etwas ist, entscheidet allein der Dateityp (`isDocument`, `docKind`); gespeichert ist alles gleich: eine Zeile in `media`, die Datei in R2 unter ihrer ID. Alles ist für jeden mit dem Passwort da.

- Text (`src/model/mediaText.ts`, `worker/mediaText.ts`): Was in einer Datei steht, liest das erste Gerät, das sie hat (pdf.js; eingescannte Seiten mit `ocr.ts`), und legt es in die Tabelle `media_text`, nicht ins Adressbuch. Die Suche findet darin. Personen, deren ganzer Name vorkommt, werden dabei verknüpft (bis zu 8); alles andere steht in den Angaben unter „Im Text genannt“ zum Bestätigen, darunter ähnliche Dokumente.
- Texte und CSV-Tabellen (`src/model/writtenText.ts`) stehen in der Datenbank, nicht in der Dateiablage (`props.written`): je Text ein eigenes kleines Yjs-Dokument in `media_text`, in dem mehrere zugleich schreiben (`openText`). Frühere Fassungen liegen in `media_text_history`: eine neue, wenn jemand anderes weiterschreibt oder nach 10 Minuten. Was vorher als Datei abgelegt war, holt `tidy()` in `worker/media.ts` beim Start des Servers herüber; die alte Datei bleibt in R2 unter `moved/<id>`.
- Ein Transkript ist ein eigenes Dokument, das zu seiner Aufnahme gehört (`props.transcriptOf`). `[1:12 Anna]` ist darin eine farbige Marke: Antippen spielt die Stelle ab.
- Kommentare (`src/model/comments.ts`, `src/components/comments/`) sind selbst kleine Texte in der Mediathek mit `props.comment`: worauf und an welcher Stelle (Sekunde, Punkt in Prozent, Seite). Unter „Dateien“ sind sie ausgeblendet, bis der Filter sie zeigt. In Texten und Tabellen steht an der Stelle nur ein Zeichen wie `<!--a1b2c3-->`; so wandert der Kommentar mit, auch wenn der Text außerhalb der App bearbeitet wird.
- Tabellen (`src/model/table.ts`, in einem Worker): CSV, TSV, Excel und JSON-Listen. Die Zeilen stehen nur in der Datei. Was eine Spalte ist, wird geraten und kann in ihrem Menü geändert werden (`props.table`); bei einem Zählerstand zählt der Zuwachs.
- Vorschau (`FileTile.tsx`): PDFs und Texte als Blatt mit geknickter Ecke, Tabellen als Ausschnitt, Audio als Streifen mit Wellenform, Gepacktes als Karton. Die Wellenform (`props.wave`, `src/model/wave.ts`) misst das erste Gerät, das die Datei hat; über 40 MB nur an einzelnen Stellen.
- Quellen (`src/model/sources.ts`, `src/components/Sources.tsx`): Jede Angabe kann mehrere haben, gespeichert als `source:<id>` an der Angabe selbst: eine Datei, wenn bekannt mit Stelle (Seite, Rechtecke, Sekunde), oder eigener Text. Steht der Wert im Dokument (Daten in allen üblichen Schreibweisen), findet `findValue` die Stelle selbst.
- Eine Datei, die irgendwo in die App gezogen wird, fragt, wohin sie gehört (`ScreenDrop.tsx`).

## Suche und Filter

Ein Suchfeld und ein Filter für alle Ansichten (`src/components/Search.tsx`, `src/model/filter.ts`); was gewählt ist, bleibt beim Wechsel der Ansicht. Am Computer hat die Liste daneben eigene, unten (`side` in `src/context.ts`). Vorschläge werden zu genauen Filtern (eine Person, ihre Familie, ihre Verbindungen, eine Art). Treffer stehen nach Art gruppiert, oben „In … suchen“. Die letzten Suchen bleiben nur auf dem Gerät. Namen verzeihen überall Tippfehler (`src/model/fuzzy.ts`). Kein Feld bekommt Vorschläge vom Browser oder System (`src/lib/noAutofill.ts`). Welche Filter eine Ansicht kennt, steht in `VIEW_FILTERS`; die anderen stehen ausgegraut unter „Mehr“. Was in einer anderen Ansicht eingeschaltet wurde, gilt weiter und lässt sich überall ausschalten.

Schnell bleiben bei vielen Kontakten: Verbindungen, Namen und Listen über das ganze Adressbuch kommen aus einem Index in `ops.ts` (`docIndex`, `memoDoc`), der aus den Änderungen nachgeführt wird. Liste und Graph zeichnen gebündelt neu (`useDocVersion` mit `throttleMs`), nur die Editoren sofort.

## KI

Alles in der App funktioniert ohne KI, sie ergänzt nur. Was andere Teile der App aufrufen, steht in `src/model/ai.ts`: `readFacts` (Sätze lesen), `readImage` (Bilder), `transcribe` (Ton, auf Wunsch mit Sprechern), `embed` und `similar` (Ähnliches finden). Ohne Antwort werfen sie einen `AiError` mit Grund und Zeitpunkt; `catchUp` holt Arbeit nach, sobald es wieder geht. Anweisungen, Formulare und Prüfung der Antworten sind für alle Anbieter gleich (`src/model/aiTasks.ts`).

Anbieter, die Reihenfolge steht in `ORDER` in `worker/ai.ts`:
- **Cloudflare Workers AI** (Binding `AI`, ohne Schlüssel): 10.000 Neuronen am Tag kostenlos, danach im Free-Plan ein Fehler bis 0 Uhr UTC. Cloudflare speichert die Inhalte nicht, garantiert die Verarbeitung aber nicht in der EU.
- **Claude**: nur wenn das Secret `ANTHROPIC_API_KEY` gesetzt ist (`npx wrangler secret put ANTHROPIC_API_KEY`), und nur wenn Cloudflare nicht kann. Kostet Geld. Nicht für Ton und Ähnlichkeit.
- **Auf dem Gerät** (`src/model/aiLocal.ts`), nur in der installierten App und nur nach Nachfrage, beide getrennt zu laden:
  - Fakten lesen: GLiNER 2.5 (273 MB, auf jedem Gerät ohne Grafikkarte). Findet Personen, Organisationen, Orte und Dinge im Satz. Ist es geladen, geht kein Fakt mehr an Cloudflare oder Claude.
  - Ähnlichkeit von Texten: dasselbe Modell wie bei Cloudflare (235 MB), braucht WebGPU.

Zum Ausprobieren gibt es das AI-Playground (Einstellungen, Entwickler-Tools; `src/components/AiPlayground.tsx`): jedes Modell einzeln fragen, auch mit genau der Anfrage eines Fakts, und seine Limits sehen. Es fragt über `/api/ai/plain` immer nur den gewählten Anbieter und zeigt dessen Fehler im Wortlaut.

Lokal läuft Workers AI nicht mit. Mit `wrangler login` und `CLOUDFLARE_AI=1 npm run dev` wird das echte benutzt, auf Kosten der Tagesmenge.

## API und MCP

Eine KI wie Claude kann über MCP im Adressbuch nachschlagen und eintragen: Einstellungen > „Mit KI verbinden“ erstellt einen API-Schlüssel und zeigt, wie es geht. Die Adresse ist `/mcp`.

- **Eine API für alles** (`src/api`): Jede Fähigkeit der App ist dort eine Aktion mit Name, Eingaben und nötigen Rechten. Auf dem Gerät läuft sie ohne Schlüssel und offline (`await contacts('search', { query: 'Anna' })` in der Konsole, `src/api/local.ts`), auf dem Server für einen Schlüssel. Von außen ist sie nicht erreichbar, nur über MCP: `worker/mcp.ts` macht aus jeder Aktion von selbst ein Werkzeug.
- **API-Schlüssel** (Entwickler-Tools > API-Schlüssel): höchstens ein Quartal gültig, Rechte je Bereich (lesen, schreiben, löschen), handeln als eine Person. Gespeichert wird nur der Hash. Wer einen erstellt hat, wird einen Monat vor dem Ende erinnert.
- **Schlüssel ändert nur die App**: `src/model/apiKeysEdit.ts` läuft nur im Browser, also nach der Anmeldung mit dem Passwort. Weder API noch MCP kennen die Schlüssel; ein Test prüft, dass nichts auf dem Server die Datei benutzt.
- **Löschen und Ersetzen** passiert erst im zweiten Schritt: Der erste sagt nur, was passieren würde, und gibt einen Code, der zehn Minuten und nur dafür gilt. Programme, die selbst fragen können, zeigen der Person die Frage direkt. Ob eine KI ohne diese Möglichkeit wirklich gefragt hat, kann der Server nicht wissen: Deshalb darf ein neuer Schlüssel nicht löschen.
- **Protokoll zuerst**: Die Hinweise an die KI (`INSTRUCTIONS` in `worker/mcp.ts`) sagen, dass sie das Gespräch als Dokument oder die Aufnahme mit Transkript ablegt und alles andere damit belegt. Fehlt so eine Quelle, steht hinter dem Ergebnis höchstens alle 20 Minuten eine Empfehlung. Nur dort trägt sich die KI selbst ein (`madeWith`).
- **Mehreres auf einmal** (`batch`, `src/api/batch.ts`): bis zu 50 Aktionen in einer Anfrage, streng nacheinander. Spätere Schritte können mit `$name` nutzen, was frühere angelegt haben. Ein Fehler hält die anderen nicht auf.
- **Anmelden** geht mit dem Schlüssel im Kopf (`Authorization: Bearer …`) oder über OAuth (`worker/oauth.ts`), so macht es Claude im Web und auf dem Handy. Zurückgeleitet wird nur zu Claude, ChatGPT und Programmen auf dem eigenen Computer.
- **Nicht dabei**: API-Schlüssel, Sicherungen zurückspielen, Einstellungen des Geräts, Gesichter erkennen, Dateien über 5 MB und Bilder von Ansichten.

## Lokal

```bash
npm install
npm run dev        # http://localhost:5173 – Worker + DO laufen lokal in workerd
```

Zweites „Gerät“ simulieren: http://b.localhost:5173 (eigener Speicher).
Offline/PWA testen: `npm run build && npm run preview`, Seite laden, Server stoppen, neu laden.

Der Ladebildschirm steht in der `index.html` selbst (`scripts/boot.ts`, `src/splash.css`); `scripts/boot-loader.js` lädt die Dateien der App und füllt dabei den Balken. Neue Versionen: `src/model/appUpdate.ts`, den Fortschritt meldet der Service Worker (`public/sw-progress.js`). Das App-Icon zeichnet `npm run app-icon` in allen Größen.

## Tests

```bash
npm test           # Logik, wenige Sekunden (Vitest)
npm run test:server # Zugang und Server, ohne Browser (Playwright)
npm run test:app   # alle Klicktests im Browser und der Server, einige Minuten (Playwright)
```

Wann welche laufen, steht in `CLAUDE.md`: so wenige wie nötig, Sicherheit zuerst.

- `tests/model/<thema>.test.ts` – Logik aus `src/model` und `worker`, ohne Browser; Helfer in `tests/model/book.ts` (`newBook`, `person`, `org`, `twoDevices` …)
- `tests/app/*.spec.ts` – echter Browser (Computer- und iPhone-Größe) gegen den echten Worker, der dafür lokal mit leerem Adressbuch startet; Helfer in `tests/app/app.ts` und `tests/app/server.ts`. Nichts davon geht ins Internet
- Tests hängen möglichst nicht am Layout: Daten kommen über ein zweites „Gerät“ (`device()`), Ansichten öffnet `openApp()`
- Nur erfundene Namen, keine echten KI- oder Kartendienste
- GitHub prüft bei Pull Requests Typen, Lint und Logik (`checks.yml`), bei Änderungen am Server dazu den Zugang (`security.yml`). Klicktests laufen dort nur von Hand

## Deploy (Cloudflare Workers Free)

Automatisch: jeder Push auf `main` deployt per GitHub Action (`.github/workflows/deploy.yml`)
nach https://contacts.thomasrosen.me. Manuell neu starten: Actions → Deploy → „Run workflow“.

Benötigtes GitHub-Secret (Settings → Secrets and variables → Actions):
- `CLOUDFLARE_API_TOKEN` – Cloudflare API-Token (Vorlage „Edit Cloudflare Workers“)

Die Account-ID steht in `wrangler.jsonc`.

Das App-Passwort `ACCESS_KEY` liegt als Secret direkt beim Worker (einmalig per `npx wrangler secret put ACCESS_KEY`)
und bleibt bei Deploys erhalten.

Manuell vom eigenen Rechner: `npx wrangler login && npm run deploy`

Backup vom Server: `GET /parties/address-book/main/backup?key=<ACCESS_KEY>`

## Kontakte auf dem iPhone (CardDAV)

Personen und Organisationen erscheinen als normales Kontakte-Konto auf dem iPhone (und am Mac) und lassen sich dort bearbeiten.
In der App: Einstellungen → Exportieren → „Kontakte abonnieren…“ (`src/components/AppleSync.tsx`: Erklärung und Profil zum Installieren, das `worker/profiles.ts` unter `/api/profil/` ausliefert).

- Server `contacts.thomasrosen.me` (`/.well-known/carddav` → `/dav/`), Benutzername = E-Mail-Adresse einer Person im Adressbuch,
  Passwort = Secret `CARDDAV_PASSWORD` (`npx wrangler secret put CARDDAV_PASSWORD`; ohne gilt `ACCESS_KEY`). Änderungen werden dieser Person zugeordnet.
- vCard 3.0 im Apple-Format (bei 4.0 zeigt das iPhone Umlaute falsch an). Lesen und schreiben: Namen, Spitzname, Telefon, E-Mail, Webseite,
  Adresse, Daten, Online-Profile, erste Notiz, Foto. Nur lesen: Firma/Position (aus der aktuellen Organisation) und alle Verbindungen als „Verwandte Namen“.
- Vom iPhone wird nur der Unterschied zur Version übernommen, die das iPhone hatte (`card_versions`), mit den normalen Operationen aus `ops.ts`.
- Löschen am iPhone ist ausgeschaltet (`CARDDAV_DELETES` in `worker/index.ts`): der Kontakt kommt beim nächsten Abgleich zurück.
- Kein Push: das iPhone fragt selbst nach (beim Öffnen der Kontakte-App und alle paar Minuten bis stündlich).

## Components

`/components/` (Einstellungen → Entwickler-Tools) zeigt alle Bausteine der App mit ihren Varianten, dazu Farben, Schrift, Icons, Animationen und ganze Ansichten. Öffentlich, ohne Passwort: Die Seite läuft mit einem erfundenen Adressbuch im Speicher und erreicht weder den Server noch das Adressbuch auf dem Gerät (`src/showcase/sandbox.ts`). Was sie zeigt, liest `scripts/scan.ts` beim Bauen aus dem Code; Beispiele, die sich nicht raten lassen, stehen in `src/showcase/given.tsx` und `examples.tsx`. Sie wird nach der App für sich gebaut (`vite build --mode components`). Beispielbild: Andromedagalaxie, NASA/JPL-Caltech.

## Kalender-Bausteine

- `src/components/calendar/` – die Bausteine und Ansichten (Monat, Woche, Tage, Tag, Liste, Zeitleiste), unabhängig von der App. Sie bekommen Termine und Aktionen über `CalendarContext`.
- Zoomen (zwei Finger, Trackpad oder Strg und Mausrad) ändert nur eine CSS-Variable (`--row` im Monat, `--hour` in den Tagen); React zeichnet erst neu, wenn sich der Inhalt ändert. Die Seite selbst lässt sich dort nicht vergrößern (`lib/use-pinch.ts`).
- `src/components/calendar/lib/i18n.ts` – alle Texte (bisher Englisch). Eine Sprache dazu: ein weiteres `Messages`-Objekt, `createI18n(locale, texte)` und `I18nContext`.
- `src/showcase/calendar/` – die Beispiele für `/components/` und ihre erfundenen Daten (`data.json`).
- `npm run registry` schreibt `registry.json` (Format der shadcn-Registry); `npx shadcn build` würde daraus die Dateien zum Veröffentlichen machen.

## 3D-Szenen zum Ausprobieren

`/3d/` ist eine öffentliche Testseite ohne Server und ohne Verbindung zum Adressbuch: Fotos oder Videos eines Ortes auswählen, starten, die berechnete Szene (Gaussian Splats) drehen und als `.ply` sichern. Alles bleibt im Browser, gerechnet wird mit WebGPU (Chrome, Edge, Safari ab 26).

- `src/scene3d/reconstruct.ts` – der Ablauf mit [splat.js](https://github.com/arrival-space/splat.js) (MIT, auf einen Commit festgelegt): Kamerapositionen aus den Fotos, dann die Szene. Hier stehen auch die Stufen „Schnell“, „Normal“, „Fein“ und wie viele Fotos sinnvoll sind.
- `src/scene3d/orbit.ts`, `viewer.tsx` – die Ansicht zum Drehen; oben ist, was auf den meisten Fotos oben ist.
- `/3d/zeit/` ist dieselbe Seite mit Zeitregler (`main-timed.tsx`). Aus den Fotos aller Jahre entsteht eine Szene; danach lernt `timeline.ts` für jeden Zeitpunkt nur Deckkraft und Farbe der Punkte, vor allem aus den Fotos dieser Zeit. Was damals niemand fotografiert hat, bleibt wie in der ganzen Szene. Das Datum kommt aus dem Anfang des Dateinamens (`2022-10-…` oder `2022-10-05…`), aus EXIF oder von Hand, `time.ts` macht daraus Jahre, Monate, Tage oder Stunden. `timeline.ts` greift in das Innere von splat.js: beim Wechsel auf einen anderen Commit prüfen.
- `/3d/gruppen/` (`groups-app.tsx`) teilt die Fotos zuerst in Gruppen, die sich überlappen (`groups.ts`): splat.js findet immer nur die größte, der Rest wird noch einmal gefragt. Die gewählten Gruppen rechnen nacheinander ohne Anzeige; wie lange und wie fein, hängt an der Zahl der Fotos (`planFor`). `tidy.ts` blendet danach aus, was über den Kasten um die Szene hinausragt, zu groß ist, direkt vor einer Kamera hängt oder nur auf einem Foto zu sehen ist.
- `/3d/video/` ist die einfache Seite nur für Videos, alle anderen Seiten nehmen Videos auch an. `video.ts` holt mit splat.js die schärfsten Bilder heraus, immer dann, wenn sich die Kamera ein Stück bewegt hat, und verfolgt dabei die Kamera. Bei einem einzelnen Video beginnt die Berechnung mit diesen Positionen.
- `/3d/ki/` ist die Seite mit den Gruppen, vergleicht die Fotos aber mit [LightGlue](https://github.com/cvg/LightGlue) (Apache 2.0) statt Punkt für Punkt. `lightglue.ts` ist das Netz für WebGPU neu geschrieben, `src/assets/match.bin` sind die Gewichte (`scripts/lightglue.py` packt sie). `compare.ts` lässt es die Punkte vergleichen, die splat.js findet, und sortiert Verwechslungen aus: Erst zählt je Foto nur der beste Weg zu den anderen (`firm`), danach kommt dazu, was zu den gefundenen Kameras passt (`agreeing`).
- `src/scene3d/frame.ts` – splat.js erwartet Fotos einer einzigen Kamera. Hoch- und Querformat und verschiedene Objektive werden deshalb vorher auf ein gemeinsames Bildfeld gebracht, der Rand zählt nicht mit.
- `src/scene3d/fixed.ts` – was auf allen Bildern gleicher Größe an derselben Stelle gleich ist und Kanten hat (Browserleiste, Knöpfe, Logo), wird erkannt: Leisten am Rand werden abgeschnitten, der Rest verdeckt und beim Rechnen ausgelassen. Sonst würden die Bilder dort zusammenpassen statt am Ort.
- „Objektiv“ erscheint nur, wenn Fotos ihre Brennweite nicht selbst nennen. Google Street View zeigt von unten nach oben 75°, das liegt weit außerhalb dessen, was splat.js selbst durchprobiert. „Automatisch“ nimmt es an, wenn kein Bild eine Brennweite hat und feste Leisten gefunden wurden.
- Der Service Worker der App lässt die Seiten aus (`ownPage` und `globIgnores` in `vite.config.ts`).

## Termine im Kalender auf dem iPhone (CalDAV)

Termine mit einem genauen Tag erscheinen als Kalender „Termine“ in Apples Kalender-App und lassen sich dort bearbeiten, verschieben und anlegen.
In der App: Einstellungen → Exportieren → „Termine abonnieren…“. Anmeldung wie bei den Kontakten.

- Server `/.well-known/caldav` → `/caldav/principal/` (ohne diese Weiterleitung lässt sich der Account gar nicht einrichten). `worker/caldav.ts` spricht das Protokoll, `src/model/caldav.ts` übersetzt in beide Richtungen, `worker/index.ts` speichert (`events`, `event_versions`, `event_extras`).
- Wie bei den Kontakten wird nur der Unterschied zur Version übernommen, die das iPhone hatte.
- Zeiten sind die Uhrzeit am Ort und gehen ohne Zeitzone raus. Ohne Ende ist ein Termin auf dem iPhone eine Stunde lang; in der App bleibt das Ende offen, auch wenn er verschoben wird. „≈“ kennt der Kalender nicht.
- Subtermine sind eigene Termine: „Einlass (Winterfest)“. Ort und Leute kommen vom Haupttermin, solange sie keine eigenen haben. Wird der Haupttermin auf dem iPhone verschoben, bleiben sie stehen.
- Teilnehmer = wer dabei war. Der Server verschickt nie etwas. Wer keine E-Mail-Adresse hat, bekommt eine Ersatzadresse `vorname.nachname+<id>@contacts.thomasrosen.me`, die nur die Teilnehmersuche des Kalenders kennt. Adressen, die niemandem gehören, bleiben am Termin (`guestEmail`) und lassen sich dort zuordnen; bekommt ein Kontakt die Adresse, passiert das von selbst.
- Organisator ist in Apples Kalender immer, wem der Kalender gehört, sonst sperrt das iPhone den Termin. Der Veranstalter aus der App steht dort nicht. Wer einen Termin auf dem iPhone anlegt, war auch dabei (in der App entfernbar).
- Was die App nicht kennt (Hinweise, Wegzeit, Link, Apples Kartenverweis), hebt der Server auf und gibt es zurück, Hinweise nur an die Person, die sie gesetzt hat.
- Serientermine bleiben auf dem iPhone eine Serie, in der App hat der Termin nur sein erstes Datum (`rrule`), die Kalenderansichten zeigen alle.
- Löschen ganzer Termine auf dem iPhone ist ausgeschaltet: der Termin kommt beim nächsten Abgleich zurück. Einzelne Daten einer Serie lassen sich löschen.
