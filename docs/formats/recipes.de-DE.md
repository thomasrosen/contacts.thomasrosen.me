---
about: Wie ein Dokument zum Rezept oder zur Anleitung wird und wie man es dafür schreibt.
words: Rezept, Rezeptseite leer, fehlt, Anleitung, kochen, backen, Zutaten, Material, Schritte, Portionen, Zubereitung, bauen, reparieren, abfotografieren
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Rezepte und Anleitungen

Ein Rezept ist ein Dokument wie jedes andere, mit einer Kategorie dafür, meist „Rezept“ oder „Anleitung“. Nur sie entscheidet. Welche Kategorien das sind, sagt ihre „Art der Kategorie“ in Einstellungen > [Kategorien](help:labels). Auch eigene wie „Backen“ können es. Über dem Text schaltest du zwischen der Ansicht als Rezept und dem Markdown um, in dem du schreibst.

Alle Rezepte stehen in der Ansicht „Rezepte“, die du oben in der Navigation auswählst. Über der Liste sortierst du sie nach dem Alphabet, nach dem Datum, an dem sie eingetragen wurden, oder nach Relevanz: zuerst, was du am häufigsten geöffnet und geändert hast. Bei jedem steht, wer es erstellt hat („Erstellt von“ in den Details) und wann es eingetragen wurde. Auch ein PDF mit so einer Kategorie steht dort. Anleitungen findest du unter „Dateien“.

Du kannst frei schreiben, eine Vorlage gibt es nicht. So wird alles erkannt:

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

- Nichts davon muss sein. Ohne `#` ist eine kurze erste Zeile der Titel, und „Zutaten“, „Material“, „Zubereitung“, „Anleitung“ oder „Tipps“ allein in einer Zeile sind Überschriften
- Zutaten gehen auch ohne Striche, wenn sie in eigenen Zeilen stehen und die meisten mit einer Menge beginnen
- Zeilen `Name: Wert` vor der ersten Überschrift sind Angaben
- `Quelle:` nennt eine Datei wie das abfotografierte Rezept, eine Adresse oder Wörter
- Listen vor dem ersten Schritt sind Zutaten oder Material
- Jeder nummerierte Punkt ist ein Schritt, fett am Anfang steht sein Name. Alles darunter gehört dazu, bis zur nächsten Zahl oder Überschrift
- Jeder Schritt zeigt, welche Zutaten er braucht. Dafür müssen sie darin so heißen wie in der Liste
- `!@{ID}` zeigt ein Bild, ein Video, eine Aufnahme oder eine Datei aus der Galerie. Bilder aus dem Internet gehen nicht
- Zeiten wie „25 Minuten“ haben einen [Timer](help:timers)

## Zutaten als Dinge

Gibt es eine Zutat als Ding, ist sie von selbst verknüpft: Ein Tipp öffnet sie, mit Bild und allem, was du über sie weißt. Für alle anderen steht in den Angaben unter „Im Text genannt“ der Knopf „Als Dinge anlegen“. Von Hand geht es wie in jedem Text mit [@](help:mentions).

Checklisten zum Abhaken gibt es nicht. Wer die Zahl der Portionen ändert, muss die Mengen selbst umrechnen.
