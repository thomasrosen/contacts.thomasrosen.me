---
about: Wie ein Dokument zum Rezept oder zur Anleitung wird und wie man es dafür schreibt.
words: Rezept, Rezeptseite leer, fehlt, Anleitung, kochen, backen, Zutaten, Material, Schritte, Portionen, Zubereitung, bauen, reparieren, abfotografieren
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Rezepte und Anleitungen

Ein Rezept ist ein Dokument wie jedes andere, mit einem Label dafür, meist „Rezept“ oder „Anleitung“. Nur das Label entscheidet. Welche Labels das sind, steht in Einstellungen > Kategorien > Labels unter „Zeigt Dokumente als“. Auch eigene wie „Backen“ können es. Über dem Text schaltest du zwischen der Ansicht als Rezept und dem Markdown um, in dem du schreibst.

Alle Rezepte stehen nach Namen in der Ansicht „Rezepte“, die du oben in der Navigation auswählst. Auch ein PDF mit so einem Label steht dort. Anleitungen findest du unter „Dateien“.

```
# Kürbissuppe

Portionen: 4
Dauer: 1 Stunde 10 Minuten

Von Mira, für kalte Abende.

!@{ID}

## Zutaten

- 800 g @{ID|Kürbis}
- 2 Zwiebeln

## Zubereitung

1. **Anbraten:** Zwiebeln 5 Minuten dünsten.

   !@{ID|So sollten sie aussehen}
2. **Kochen:** Kürbis dazugeben, 25 Minuten köcheln.

Quelle: @{ID}
```

- Zeilen `Name: Wert` vor der ersten Überschrift stehen als Angaben oben
- `Quelle:` nennt eine Datei wie das abfotografierte Rezept, eine Adresse oder Wörter
- Listen vor dem ersten Schritt sind Zutaten oder Material
- Jeder nummerierte Punkt ist ein Schritt, fett am Anfang steht sein Name
- Jeder Schritt zeigt, welche Zutaten er braucht. Dafür müssen sie darin so heißen wie in der Liste
- `!@{ID}` zeigt ein Bild, ein Video, eine Aufnahme oder eine Datei aus der Galerie. Bilder aus dem Internet gehen nicht
- Zeiten wie „25 Minuten“ starten einen [Timer](help:timers)

## Zutaten als Dinge

Gibt es eine Zutat als Ding, ist sie von selbst verknüpft: Ein Tipp öffnet sie, mit Bild und allem, was du über sie weißt. Für alle anderen steht in den Angaben unter „Im Text genannt“ der Knopf „Als Dinge anlegen“. Von Hand geht es wie in jedem Text mit [@](help:mentions).

Checklisten zum Abhaken gibt es nicht. Wer die Zahl der Portionen ändert, muss die Mengen selbst umrechnen.
