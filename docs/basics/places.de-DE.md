---
about: Was ein Ort ist, wie aus Adressen Orte werden, dazu ihre Kategorien und ihr Standort.
words: Karte, Ort, Adresse, Standort, Straße, Stadt, Postleitzahl, Bundesland, Land, Kategorie, Sightseeing, Umkreis, Position, Koordinaten, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: map, types, life-story, labels, tidy-up
---
# Orte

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

## In anderen Karten öffnen

An jeder Adresse, auch bei Personen und Terminen, und an jedem Ort: Rechtsklick oder langes Drücken öffnet sie in Google Maps, Apple Karten oder OpenStreetMap.

## Orte hinzufügen

Ein geteilter Link aus Google Maps oder Apple Karten lässt sich in jedes Adressfeld einfügen. Gespeicherte Listen aus Google Maps kommen über den [Import](help:import-export).

Umrisse und Adressen kommen von OpenStreetMap. Karten, die du oft ansiehst, bleiben ohne Internet auf dem Gerät.

## Für eine KI

`get` eines Orts nennt `level` (welcher Teil der Adresse), `liesIn` und `inside`. Einträge ohne `id` sind noch nicht gespeichert: `create_place` mit `level` und `address` legt sie an, etwa für eine Kategorie. Kategorien kommen als `labels`, ein Standort an einer Adresse als `geo` des Felds.
