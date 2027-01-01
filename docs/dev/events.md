# Termine und Kalender

Für Benutzer: [Termine und Kalender](../basics/events.de-DE.md), [Ungefähre Daten](../formats/dates.de-DE.md). Auf dem iPhone: [iPhone](iphone.md#termine-caldav).

## Termine

Ein Termin ist ein Ding der Art `event` (`src/model/events.ts`, Editor in `src/components/EventEditor.tsx`, Zeile in `src/components/EventRow.tsx`) mit Name, Beginn, Ende, Ort (dasselbe Feld `adr` wie bei Personen), Notizen, Veranstaltern (`host`) und denen, die da waren (`guest`), je ein Eintrag pro Person oder Organisation.

- Beginn und Ende sind Daten wie alle anderen (Angabe `date` mit der Bezeichnung „Beginn“ oder „Ende“, `DATE_LABELS` in `src/model/ops.ts`). Frühere Daten hat `src/model/uniformDates.ts` einmalig umgewandelt, der alte Stand steht in `migrated`
- Ein ganzes Datum kann eine Uhrzeit haben (`2026-12-22T21:00`, die Uhr vor Ort). Mit Uhrzeit gilt „≈“ in Stunden (`+2h/-1h`), und der Termin zeigt „An dem Tag“ (`EventDay.tsx`), wenn in den Stunden um ihn noch etwas anderes ist (`hasNeighbours`)
- Steht beim Ende nur eine Uhrzeit, ergibt sich der Tag aus dem Beginn, auch nach Mitternacht. Verschiebt sich der Beginn, wandert das Ende mit
- Subtermine sind eigene Termine, verknüpft mit `partOf` (`src/components/SubEvents.tsx`). Ort und Personen gelten vom Haupttermin, solange am Subtermin nichts Eigenes steht. Wird der Haupttermin verschoben, bietet die App an, sie mit zu verschieben
- Ein Typ (`eventType`: `holiday` ist ein Feiertag, leer ein normaler Termin) bestimmt die Farbe. Serien haben `rrule`
- Zusammengeführte Kontakte zählen als der eine, der bleibt
- Gelöschte Termine und solche ohne Datum stehen in der Liste hinter dem Knopf oben links

## Was von selbst im Kalender steht

- **Besondere Tage** (`src/model/specialDays.ts`), abgeleitet und nirgends gespeichert: Geburtstage, Hochzeits- und Jahrestage (auch aus dem Beginn einer Paar-Verbindung, für beide nur einmal), Todestage, Gründungstage und eigene Daten. Was jedes Jahr wiederkommt, steht zweimal da, das letzte und das nächste Mal, nur mit bekanntem Tag und Monat. Nach Tod, Auflösung oder Trennung nicht mehr. Jede Art lässt sich in der Suche unter „Kalender“ ausblenden (`eventsHidden`, nur auf dem Gerät)
- **Feiertage** (`src/model/holidays.ts`) werden aus Regeln berechnet, für jedes Jahr und ohne etwas zu laden: Deutschland nach Bundesland samt DDR, Österreich, Frankreich, Bräuche und Welttage, jeweils mit den Jahren, in denen sie galten. Wird einer bearbeitet, speichert ein Ding der Art `holiday` nur den Unterschied (`src/model/ownHolidays.ts`). Eigene Feiertage sind Termine mit diesem Typ
- **Fakten** mit einer Zeit (`src/model/factCalendar.ts`): bis zu sieben Tage an den Tagen, bis zu sechs Monate am Anfang jedes Monats, sonst beim Jahr

## Ansichten

- Monat, Woche, Tag, Liste und Rückblick (`src/components/Calendar.tsx`). Welche und an welchem Tag steht in `calendar` in `src/state/ui.ts` und gehört zum Weg zurück
- Gebaut aus den [Kalender-Bausteinen](ui.md#kalender-bausteine), `calendarItems.ts` sammelt monatsweise ein, was sie zeigen
- An welchen Tagen ein Termin steht, sagen `firstAndLastDay` und `laterDays` (`src/model/events.ts`), in den Bausteinen `lastDayOf` (`src/components/calendar/lib/layout.ts`). Endet er um Mitternacht oder ist sein Ende nicht bekannt, zählt der nächste Tag nicht. Ab 24 Stunden ist er ein Balken über den Stunden, darunter steht er in den Stunden beider Tage
- Termine lassen sich ziehen (Serien nicht), ein Doppelklick in die Stunden legt einen an. Langes Drücken auf einen Tag (Zelle im Monat, Kopf eines Tages, Wochenleiste) legt einen ganztägigen an, sobald man loslässt (`src/components/calendar/lib/use-hold.ts`). Bleibt er leer, ist er danach wieder weg
- Liste (`src/components/Events.tsx`): Vergangenheit oben, Zukunft unten, sie beginnt bei heute. Jahre kommen beim Scrollen dazu, zurück bis zum ersten Eintrag, voraus 100 Jahre. Damit nichts springt, liegt über der Liste freier Platz, aus dem die neuen Jahre genommen werden
- Rückblick (`src/components/Past.tsx`, `src/model/past.ts`): was in einem Jahr, Monat, einer Woche oder an einem Tag war, aus Fotos, Terminen, Verbindungen, Adressen und besonderen Tagen

## Seite eines Termins

`src/components/EventPage.tsx` zeigt alles aus seiner Zeit und seinem Gebiet Tag für Tag neben einer Karte mit dem Weg. Die Karte zeigt den Tag, den man gerade liest, und scrollt mit der Seite weg.

- Dieselbe Seite steht groß, auf der kleinen Karte und im Sheet am Handy (`EventBody` in `src/components/PageView.tsx`). Dort macht erst „Bearbeiten“ daraus den `EventEditor`, bei neuen und gelöschten Terminen steht er gleich da
- Oben wie bei Personen (`Hero` in `src/components/Columns.tsx`), der Tag statt des Profilbilds. Gibt es ein Foto, steht der Tag auf dessen unterer Kante
- Gleich darunter, am Handy noch vor der Karte, eine Gruppe mit den Tasks und `AddSubEvent` (`src/components/SubEvents.tsx`), dieselbe Zeile wie beim Bearbeiten
- Darunter das Programm aus den Subterminen ([was man sieht](../basics/events.de-DE.md)), an dem Tag, zu dem es gehört (`Day`). Die Tage stehen so weit oben, solange nichts anderes an ihnen ist, sonst unter Personen und Notizen. Geht ein Termin über mehrere Tage, hat jeder seine Überschrift, auch wenn erst an einem etwas ist. Zeitleiste, Spalten oder Zeilen entscheidet `programOf` (`src/model/program.ts`) für den ganzen Tag danach, wie viel höchstens gleichzeitig ist, gezeichnet wird es in `src/components/Program.tsx` und `SubEvents.tsx`. Ohne Ende gilt eine Stunde, aber nie bis in das Nächste. Was fast den ganzen Tag an einem anderen Ort nebenher läuft, steht allein darüber, sonst wäre der ganze Tag getrennt. Ein Raum (`extended` der Adresse) steht ohne den Ort da, wenn es der des Haupttermins ist. „An dem Tag“ lässt die eigenen Subtermine weg
- Was dazugehört, sagt `src/model/journey.ts`: Fotos, Subtermine, andere Termine, besuchte Orte und Notizen eines Tages (`day` an der Notiz)
- Ein Tag endet in der längsten Pause der Nacht, nicht um Mitternacht
- Das Gebiet folgt daraus, wie genau die Adresse ist (`src/model/eventArea.ts`): ein Land, eine Stadt mit Umgebung oder 5 km um ein Haus. `radius` an der Adresse („Umkreis“) legt es anders fest
- Ist außer dem Ort nichts auf der Karte, ist es dieselbe wie auf der Seite des Orts (`PlaceSpot`, `PlacePanel`): mit Nadel in der Farbe der Organisation dort. Mit Fotos, Subterminen oder einem Weg ist es `src/components/JourneyMap.tsx`, der Ort sieht darauf genauso aus
- Still sind beide, wie jede kleine Karte. Ein Tipp öffnet die große nur mit den Orten des Termins (`src/components/showPlaces.ts`). Das ist ein Filter der Suche, der Termin mit `role: 'at'` (`src/model/token.ts`). Was dann auf der Karte steht, sagt `src/model/eventSpots.ts`, in anderen Ansichten gilt er wie der Termin selbst
- Diese Karte beginnt so nah, wie der Ort bekannt ist (`sight`): ein Haus mit den Straßen darum, sonst die ganze Straße, der Stadtteil oder die Stadt. Was sie davon noch nicht kennt, sucht die Seite beim Öffnen, vom Genauen zum Groben (`nextTarget` in `src/model/geoPeople.ts`)
