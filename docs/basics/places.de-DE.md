---
about: Was ein Ort ist, wie aus Adressen Orte werden, Kategorien und Standort von Orten und was die Karte zeigt.
words: Karte, Ort, Adresse, Standort, Straße, Stadt, Postleitzahl, Bundesland, Land, Kategorie, Sightseeing, Umkreis, Position, Koordinaten, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: types, life-story, labels, tidy-up, map-sheets, map-move
---
# Orte und Karte

Ein Ort ist ein Haus, eine Straße, eine Postleitzahl, eine Stadt, ein Bundesland oder ein Land. Oder ein Punkt mit eigenem Namen, etwa ein Aussichtspunkt. Das Café dort ist eine Organisation mit dieser Adresse.

## Aus Adressen

Jeder Teil einer Adresse ist ein eigener Ort. „Hauptstraße 5a, 50667 Köln, Deutschland“ liegt in:

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Deutschland

Die Seite eines Orts zeigt, worin er liegt, was darin liegt und alle, die dort sind oder waren. Ein Ort ist da, solange eine Adresse darin liegt. Anlegen und löschen musst du ihn nicht.

Wer eine Adresse ändert, benennt keinen Ort um: Die Adresse liegt danach in einem anderen. Groß und klein, Leerzeichen und „Str.“ statt „Straße“ machen keinen Unterschied, alles andere schon. Fallen zwei Schreibweisen auf, etwa „Koeln“ und „Köln“, fragen die [Benachrichtigungen](help:tidy-up), welche bleibt. Die Adressen der anderen werden dann umgeschrieben.

## Kategorien, Standort, Notizen

Jeder Ort kann [Kategorien](help:labels) haben, etwa „Sightseeing“, dazu einen Standort und Notizen. Sie bleiben am Ort, auch wenn keine Adresse mehr darin liegt. Die Benachrichtigungen bieten dann an, ihn zu löschen.

Den Standort gibt es auch an jeder Adresse: „Bearbeiten“, dann an der Adresse „Feld hinzufügen“ > „Standort“. Bei einer Adresse mit Hausnummer gilt er für alle in diesem Haus.

## Auf der Karte

- Personen und Orte sind rund, Organisationen eckig, Fotos liegen dort, wo sie entstanden sind
- Orte und Organisationen haben Farbe und Symbol ihrer Kategorie, oder ihr Bild. Bei Orten ist das ein verknüpftes Foto ohne Personen
- Der Name steht rechts daneben, solange dort Platz ist
- Ein Tipp macht daraus eine große Nadel, deren Spitze die genaue Stelle zeigt
- Was sich überlappt, wird eine Gruppe. Ein Tipp fährt heran
- Rechtsklick oder langes Drücken > „Alle anzeigen“ zeigt alles in einem Umkreis, auch als Filter
- Was zu sehen ist, wählst du im Suchfeld

Blasse, gestrichelte Orte stehen nur ungefähr da. „Verschieben“ setzt die genaue Stelle.

## Orte hinzufügen

Ein geteilter Link aus Google Maps oder Apple Karten lässt sich in jedes Adressfeld einfügen. Gespeicherte Listen aus Google Maps kommen über den [Import](help:import-export).

Umrisse und Adressen kommen von OpenStreetMap. Karten, die du oft ansiehst, bleiben ohne Internet auf dem Gerät.

## Für eine KI

`get` eines Orts nennt `level` (welcher Teil der Adresse), `liesIn` und `inside`. Einträge ohne `id` sind noch nicht gespeichert: `create_place` mit `level` und `address` legt sie an, etwa für eine Kategorie. Kategorien kommen als `labels`, ein Standort an einer Adresse als `geo` des Felds.
