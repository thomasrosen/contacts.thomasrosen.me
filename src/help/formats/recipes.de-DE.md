---
about: Wie ein Text zum Rezept oder zur Anleitung wird und wie man ihn dafür schreibt.
words: Rezept, Anleitung, kochen, backen, Zutaten, Material, Schritte, Portionen, Zubereitung, bauen, reparieren, abfotografieren
tools: add_file, change_media, write_text, replace_text
see: timers, markdown, mentions
---
# Rezepte und Anleitungen

Ein Text wird zum Rezept oder zur Anleitung, wenn er oben sagt, dass er eines ist. Beim Lesen stehen dann Zutaten, Schritte und Bilder schön geordnet da. „Bearbeiten“ zeigt den Text. In den Angaben lässt sich unter „Art“ umschalten.

```
---
Art: Rezept
Portionen: 4
Dauer: 1 Stunde 10 Minuten
Quelle: @{ID}
---
# Kürbissuppe

Von Mira, für kalte Abende.

!@{ID}

## Zutaten

- 800 g Kürbis
- 2 Zwiebeln

## Zubereitung

1. **Anbraten:** Zwiebeln 5 Minuten dünsten.

   !@{ID|So sollten sie aussehen}
2. **Kochen:** Kürbis dazugeben, 25 Minuten köcheln.
```

- `Art` ist `Rezept` oder `Anleitung`, jede andere Zeile `Name: Wert` steht als Angabe oben
- `Quelle` nennt eine Datei wie das abfotografierte Rezept, eine Adresse oder Wörter
- Listen vor dem ersten Schritt sind Zutaten oder Material
- Jeder nummerierte Punkt ist ein Schritt, fett am Anfang steht sein Name
- `!@{ID}` zeigt ein Bild, ein Video, eine Aufnahme oder eine Datei aus der Galerie. Das erste Bild vor den Zutaten steht groß oben. Bilder aus dem Internet gehen nicht
- Zeiten wie „25 Minuten“ starten einen [Timer](help:timers)

Checklisten zum Abhaken gibt es nicht. Wer die Zahl der Portionen ändert, muss die Mengen selbst umrechnen.
