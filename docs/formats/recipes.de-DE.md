---
about: Wie ein Dokument zum Rezept oder zur Anleitung wird und wie man es dafür schreibt.
words: Rezept, Rezeptseite leer, fehlt, Anleitung, kochen, backen, Zutaten, Material, Schritte, Portionen, Zubereitung, bauen, reparieren, abfotografieren
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Rezepte und Anleitungen

Ein Rezept ist ein Dokument wie jedes andere, mit einer Kategorie dafür, meist „Rezept“ oder „Anleitung“. Nur sie entscheidet. Welche Kategorien das sind, sagt ihre „Art der Kategorie“ in Einstellungen > [Kategorien](help:labels). Auch eigene wie „Backen“ können es.

Wie ein Rezept aussieht, wie du dich darin bewegst und wie du darin suchst, steht unter [Rezepte ansehen](help:recipe-view).

Du kannst frei schreiben, eine Vorlage gibt es nicht. Am schönsten wird es so:

```
!@{ID}

# Kürbissuppe

Für kalte Abende, von Mira.

Portionen: 4
Dauer: 1 Stunde 10 Minuten

## Zutaten

- 800 g @{ID|Kürbis}
- 2 Zwiebeln

## Zubereitung

### Anbraten

Zwiebeln 5 Minuten dünsten.

!@{ID|So sollten sie aussehen}

### Kochen

Kürbis dazugeben, 25 Minuten köcheln.

| Topf | Dauer |
| --- | --- |
| Schnellkochtopf | 8 Minuten |

## Tipps

Schmeckt aufgewärmt noch besser.

Quelle: @{ID}
```

- `#` ist der Titel, `##` ein Kapitel, `###` ein Schritt. Die Schritte zählt die App selbst, auch über mehrere Kapitel, die Zahl gehört also nicht in die Überschrift
- Das Bild über oder direkt unter dem Titel ist das Titelbild. Der Text unter dem Titel ist die Beschreibung, sie steht auf dem Titelbild und auf der Kachel
- Zeilen `Name: Wert` vor dem ersten Kapitel sind Angaben. Dauer und Portionen stehen auf dem Titelbild
- Zutaten sind eine Liste mit der Menge vorn. Ein `###` darin wie „Für den Teig“ ist eine Gruppe und kein Schritt
- Alles unter einem `###` gehört zum Schritt: Text, Listen, Tabellen, Bilder
- `!@{ID}` zeigt ein Bild, ein Video, eine Aufnahme oder eine Datei aus der Galerie. Bilder aus dem Internet gehen nicht
- Jeder Schritt zeigt, welche Zutaten er braucht. Dafür müssen sie darin so heißen wie in der Liste
- Zeiten wie „25 Minuten“ haben einen [Timer](help:timers), auch in Tabellen
- `Quelle:` nennt eine Datei wie das abfotografierte Rezept, eine Adresse oder Wörter

Nichts davon muss sein. Auch nummerierte Listen sind Schritte (`1. **Anbraten:** …`), ohne `#` ist eine kurze erste Zeile der Titel, und „Zutaten“ oder „Zubereitung“ allein in einer Zeile sind Überschriften.

## Zutaten als Dinge

Gibt es eine Zutat als Ding, ist sie von selbst verknüpft: Ein Tipp öffnet sie, mit Bild und allem, was du über sie weißt. Für alle anderen steht in den Angaben unter „Im Text genannt“ der Knopf „Als Dinge anlegen“. Von Hand geht es wie in jedem Text mit [@](help:mentions).

Checklisten zum Abhaken gibt es nicht. Wer die Zahl der Portionen ändert, muss die Mengen selbst umrechnen.
