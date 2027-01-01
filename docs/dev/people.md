# Personen und Verbindungen

Für Benutzer: [Personen und Organisationen](../basics/people.de-DE.md), [Verbindungen](../basics/connections.de-DE.md), [Kategorien](../basics/labels.de-DE.md), [Ungefähre Daten](../formats/dates.de-DE.md), [Aufräumen und Zurückholen](../basics/tidy-up.de-DE.md), [Importieren und Exportieren](../connect/import-export.de-DE.md). Familie und Organisationen haben eigene Seiten: [Familie](family.md), [Organisationen](orgs.md).

## Daten

Jedes Datum wird mit derselben Komponente eingegeben (`src/components/DateInput.tsx`): Felder wie Geburtstag, Von und Bis an Verbindungen, Adressen, Telefonnummern, E-Mail-Adressen, Webseiten und Profilen.

- Tag, Monat und Jahr sind einzelne Felder nur für Ziffern, jedes kann leer bleiben. Das Kalender-Symbol öffnet die Datumsauswahl des Browsers
- Gespeichert wird ISO 8601 bis zum letzten bekannten Teil (`2023`, `2023-10`, `2023-10-04`), ohne Jahr wie in vCard (`--10-04`). Von und Bis brauchen ein Jahr
- „≈“ steht als `approx` am Feld, an Adressen als `startApprox` und `endApprox` (`src/model/period.ts`): Jahre als Zahl, Monate mit `m`, Tage mit `d`, mit Vorzeichen (`+5`, `-5`, `+2/-5`). Zur Wahl stehen 1 bis 3 Tage oder 1 bis 2 Wochen (nur mit Tag), 1 bis 9 Monate (nur mit Monat), 1 bis 100 Jahre
- Ältere Werte ohne Vorzeichen gelten bei Von als „später“ und bei Bis als „früher“
- Eine Verbindung gilt als vorbei, sobald das eingetragene Bis erreicht ist
- Daten ohne Tag oder Monat gehen nicht ans iPhone

**Wichtige Daten** (`src/components/OwnDates.tsx`, Texte in `src/model/dates.ts`): Geburt, Tod, Hochzeit, Gründung, Auflösung und eigene sind Einträge `date`, das Label sagt, welches es ist. Sie stehen in der Reihenfolge, in der sie passiert sind, mit Alter oder „vor … Jahren“. Wer eine Organisation gegründet hat, ist eine Verbindung mit der Rolle „Gründungsmitglied“.

## Online-Profile

Eintrag `social` an Personen und Organisationen (`src/components/ProfileValue.tsx`): ein Benutzername oder ein Link. Ein eingefügter Link stellt den Dienst selbst ein.

- Vorlagen (`src/model/profileTemplate.ts`, Einstellungen > Kategorien > „Vorlagen für Online-Profile“) sind Dinge der Art `socialService`: Links, in denen nur benannte Regex-Gruppen Muster sind. `(?<U>…)` ist der Benutzername, `(?<L>…)` die Sprache, `%` kurz für den Benutzernamen, alles andere normaler Text. So geht dieselbe Vorlage in beide Richtungen
- Steht nur ein Name da und die Vorlage hat eine Sprache, liegt deren Code als `lang` am Eintrag (leer heißt `de`)
- Wikipedia und Wikidata bekommt jedes Adressbuch einmal (`src/model/profileServices.ts`)
- Aufs iPhone gehen Name und Link. Wird der Name dort geändert, ersetzt er den Link

## Kategorien

Auf Deutsch heißen alle in der App Kategorien, auf Englisch Labels. Alle stehen in einem Fenster, Einstellungen > Kategorien (`src/components/CategoriesDialog.tsx`, Felder in `Categories.tsx`). Der Code richtet sich immer nach der „Art der Kategorie“, nie nach Namen oder IDs.

**Von Verbindungen** (`categoryOf` in `ops.ts`):

- Ein Name für jetzt („ist zusammen mit“) und auf Wunsch einer für vorbei („ist Ex von“). Vorbei ist im Graphen gestrichelt, in derselben Farbe
- In beide Richtungen (`dir: both`, im Graphen ohne Pfeile) oder gerichtet. Eine gerichtete kann eine andere als „Umgekehrt“ haben (`reverse`, beide zeigen aufeinander: „ist Elternteil von“ und „ist Kind von“). Von der anderen Seite gelesen zeigt die App deren Namen und Farbe
- Von und Zu sagen, was an den Enden stehen darf (`fromKinds`, `toKinds`: Personen, Organisationen, leer heißt alle). Bei ungerichteten steht in beiden dasselbe
- Art (`categoryType`): zwischen Personen `couple`, `relative`, `sibling`, `parent`, `child` (die letzten beiden nur gerichtet), zwischen Organisationen `part-of`, `umbrella`, `together`. Mehrere Kategorien dürfen dieselbe Art haben
- Eine neue Verbindung zwischen zwei Personen hat erst keine Art (`unset`) und zählt so lange nirgends
- Verbunden wird überall mit demselben Dialog (`src/components/ConnectionAdd.tsx`): zwei Seiten, jede fest oder offen

**Von Organisationen, Orten, Fotos und Dateien** (Dinge der Art `orgCategory`):

- Mehrere sind möglich, an Organisationen und Orten jede mit eigenem Von und Bis. Früheres ist blass und steht hinten
- `usedFor` sagt, wofür es eine gibt (Personen, Organisationen, Orte, Fotos und Videos, Dateien). Nur dort wird sie angeboten. Ohne Angabe: Organisationen
- Das Symbol der ersten ist das Icon der Organisation, solange sie kein Logo hat. Am Ort stehen unter seinen eigenen die Kategorien seiner Organisationen, nur zum Lesen
- Art `guide`: Texte mit dieser Kategorie sind Rezepte oder Anleitungen ([Dokumente](documents.md))

**Von Adressen** (Dinge der Art `addressLabel`): Die Art (`addressType`) sagt, ob jemand dort wohnt, arbeitet, zu Besuch war oder hin möchte ([Orte](places.md#adressen-von-personen)).

**Symbol und Farbe:** Jede Kategorie kann ein Symbol haben (`icon`), eine Farbe (`color`), beides oder nichts. Verbindungen haben immer eine Farbe. Zur Auswahl stehen die Material Symbols aus `src/model/symbolNames.ts`, gezeichnet aus `src/components/symbols.ts`. Ein neues kommt in beide und mit Namen und Suchwörtern als `symbols.…` in die Texte. Das frühere `emoji` bleibt für ältere Apps gespeichert und erscheint als das Symbol oder die Farbe, für die es steht (`src/model/mark.ts`).

## Verbindungen auf der Seite einer Person

Für Benutzer: [Verbindungen](../basics/connections.de-DE.md). Die Seite nennt nur die wichtigsten (`src/components/PersonConnections.tsx`, Auswahl in `src/model/closest.ts`), in zwei Listen.

- **Familie:** wer über eine Kategorie der Familie verbunden ist (`isFamilyCategory`, wie im Stammbaum: ein Paar zählt nur, wenn es noch besteht und kein Date ist). „Verwandtschaft hinzufügen“ öffnet `ConnectionAddDialog` mit `family`: Der bietet nur Kategorien der Familie an und beginnt mit „verwandt“, wenn es die gibt
- **Freunde und weitere Verbindungen:** alle anderen Personen. Was Freundschaft ist, sagt der Name der Kategorie („befreundet“, „friend“ …), „beste“ steht in Kategorie oder Rolle. Kennt ein Adressbuch kein solches Wort, zählt jede Verbindung
- Bleibt nur eine einzige Person übrig, steht sie gleich mit da. Die Suche in einer Liste findet immer in allen

## Relevante Personen

Unter den Verbindungen einer Person (`src/components/RelevantPeople.tsx`, `src/model/together.ts`): alle, mit denen sie etwas gemeinsam hat, ohne verbunden zu sein. Abgeleitet und nirgends gespeichert.

- Es zählen gemeinsame Organisationen (nicht, wenn sich die Zeiträume sicher nicht überschneiden), Fotos, auf denen beide verknüpft sind, und Termine, bei denen beide waren (ein Termin mit seinen Teilen einmal), jedes gleich viel
- Zuerst stehen drei da, „Alle anzeigen“ öffnet den Rest. Sortiert ist wie bei den Verbindungen (`byTogether`): wie nah sich die beiden sind (`tieOf` in `closest.ts`, mit dem, was sie gemeinsam haben), dazu ein wenig, was gerade [relevant](structure.md#relevanz) ist. Familie ist dabei ein Grund von mehreren und steht nicht mehr immer vorn. Bei Verbindungen danach die neueste zuerst
- Der Knopf neben der Überschrift (`src/components/SortButton.tsx`) sortiert nach Relevanz oder Alphabet. Jede Liste merkt sich das für sich, nur auf dem Gerät

## Benachrichtigungen

Einstellungen > „Benachrichtigungen“ (`src/components/Inbox.tsx`, `src/model/inbox.ts`): alles, was die App zum Aufräumen vorschlägt, dazu ganz oben neue Versionen.

- Vorschläge werden jedes Mal neu gefunden und nicht gespeichert: Duplikate, Verwandtschaften, Organisationen, Orte (`tidyBook`), gleiche Dateien und bessere Daten (`tidyFiles`). Was nicht mehr stimmt, ist von selbst weg
- Im Adressbuch steht je Vorschlag nur, seit wann er bekannt ist und wer ihn wann übersprungen oder erledigt hat (`inbox` in `getRoots`). Das gilt für alle und wird nie gelöscht
- Ein neuer Vorschlag braucht eine Art in `SORTS`, wo er gefunden wird, und wie er in `Inbox.tsx` aussieht
- **Duplikate** (`src/components/Duplicates.tsx`, `src/model/duplicates.ts`): Personen, Organisationen und Dinge, auch drei und mehr. Es zählt nach festen Regeln: gleicher Name, E-Mail-Adresse, Telefonnummer, Profil, Webseite und Geburtstag. Nur der Name ist wahrscheinlicher ein Duplikat, wenn in einem Eintrag fast nichts steht. Ab 90 % ist „Zusammenführen“ hervorgehoben. „Kein Duplikat“ steht im Adressbuch (`meta`, `apart:…`). Beim Zusammenführen bleibt der ältere Eintrag
- **Verwandtschaften** und **Organisationen**: siehe [Familie](family.md#aufräumen) und [Organisationen](orgs.md#aufräumen)

## vCard importieren

Bei jedem Kontakt „Import“, für eine ganze Datei Einstellungen > Importieren > vCard-Datei (`src/model/vcardImport.ts`, Dialog in `src/components/VCardImport.tsx`). Export: `src/model/vcard.ts` (vCard 4.0).

- Jede Karte erscheint wie im Editor, nur mit dem, was noch fehlt. Werte lassen sich vorher ändern oder weglassen
- „Importieren zu“ zeigt den besten Treffer (gleiche ID, E-Mail, Telefonnummer oder ähnlicher Name), grün wenn sicher, orange wenn nur ähnlich. Antippen wählt jemand anderen, „neu anlegen“ oder „nicht importieren“
- Firma und Position werden eine Organisation mit Rolle, verwandte Namen Personen (auch Apples Mother, Sister …)
- Geschrieben wird erst beim Bestätigen, als normale Änderungen: nur hinzufügen, nichts löschen. Ein abweichender Vor- oder Nachname ersetzt nur, wenn man ihn anhakt
- Mehrere Karten: Jede ist Ja, Nein oder offen, importiert werden nur die mit Ja (`src/components/DecisionToggle.tsx`). „N importieren“ fragt mit den Zahlen nach
- Ziehen am Computer (`src/components/ScreenDrop.tsx`, `src/components/PhotoUpload.tsx`, `src/components/fileDrag.ts`): Auf der offenen Seite einer Person gilt der Rahmen nur ihr, überall sonst dem ganzen Bildschirm

## Statistik

- Speicherplatz ganz oben (`src/components/StorageCards.tsx`, `src/model/storage.ts`): Datenbank, Fotos im Dateispeicher und was auf diesem Gerät Platz braucht. Der Browser nennt nur die Summe, gezählt wird deshalb jede Datenbank (`src/model/dbBytes.ts`) und jeder Cache einzeln. „Browser“ ist, was übrig bleibt. Eine neue Datenbank gehört in `localStorageUse`
- Darunter die Grenze für Fotos und Dateien auf diesem Gerät (25 MB bis beliebig viel, `src/model/mediaKeep.ts`, beim Abmelden weg): Wird es mehr, geht zuerst, was hier am wenigsten geöffnet wurde. Die kleinsten Vorschauen, Profilbilder und noch nicht Gesendetes bleiben immer. „Cache leeren“ (`src/model/cache.ts`) löscht auf Wunsch Fotos, Karte und KI-Modelle. Beides betrifft nur das Gerät und ist deshalb keine Aktion der API
- Zahlen (`src/components/Dashboard.tsx`, `src/model/stats.ts`, `src/model/dashboard.ts`): Personen, Organisationen, Verbindungen, Alter, Geburtstage, Vornamen je Generation, Städte und Länder, Grade der Trennung, wer beigetragen hat. Oben lässt sich eingrenzen, um wen es geht und welche Arten von Verbindung zählen (`scopeOf` in `stats.ts`). Ein Klick auf eine Säule zeigt die Personen dahinter
- **Generationen** („Millennials“, 1981 bis 1996) sind Dinge der Art `generation` mit `label`, `fromYear` und `toYear` (`src/model/generations.ts`, ohne `toYear` offen). Sie dürfen sich überschneiden. Einstellungen > Kategorien > „Generationen“ (`src/components/Generations.tsx`) ändert sie, Stammbaum, Statistik und Graph richten sich danach. Jedes Adressbuch bekommt die üblichen einmal (`DEFAULT_GENERATIONS`), eine gelöschte bleibt gelöscht. Vornamen je Generation: Pew Research Center, Alpha und Beta nach McCrindle
