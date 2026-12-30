---
about: Wie CSV, TSV und Excel gelesen werden und was die Auswertung zeigt.
words: Tabelle, CSV, TSV, Excel, xlsx, Spalte, Zeile, Statistik, Auswertung, Diagramm, Zählerstand, Summe
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tabellen

CSV, TSV und Excel (.xlsx, nur das erste Blatt) werden als Tabelle gezeigt. CSV und TSV lassen sich ändern: Zellen antippen, Zeilen hinzufügen oder unter „Text“ alles auf einmal.

## Aufbau einer CSV-Datei

```
Datum,Zählerstand,Notiz
2026-01-31,14230,
2026-02-28,14391,"Heizung, neu eingestellt"
```

- Die erste Zeile nennt die Spalten
- Steht ein Trennzeichen oder eine neue Zeile in einer Zelle, kommt sie in Anführungszeichen
- Am sichersten sind Daten wie `2026-01-31`

## Spalten

Die App rät, was eine Spalte ist: Text, Zahl, Datum, Dauer, Person, Organisation, Ja/Nein oder Link. Im Menü der Spalte lässt es sich ändern.

- **Person** und **Organisation** verknüpfen Namen mit dem Adressbuch
- **Zählerstand** ist eine Zahl, die immer steigt. Gezählt wird dann der Zuwachs, also der Verbrauch
- **Ignorieren** lässt eine Spalte aus der Auswertung

## Auswertung

Summen, Durchschnitt, Verlauf nach Jahr und Monat, Wochentage und das Häufigste. Ein Klick auf einen Balken schränkt alles darauf ein.

Formeln gibt es nicht, und mehrere Tabellen lassen sich nicht miteinander verknüpfen.
