---
about: Die genaue Schreibweise für Suchen, mit allen Schlüsseln.
words: Suchsprache, Syntax, Operatoren, Schlüssel, formal, kind, date, near, Klammern, genau, erweitert
tools: search
see: search, dates
---
# Suchsprache

Jeder Satz im Suchfeld wird in diese Schreibweise übersetzt. Du kannst sie auch direkt eintippen, allein oder mit Wörtern gemischt.

| Schlüssel | Bedeutung | Beispiel |
| --- | --- | --- |
| `kind:` | was es ist | `kind:photo` |
| `with:` | wer dabei oder darauf ist | `with:"Mira"` |
| `made:` | wer es gemacht hat | `made:"Mira"` |
| `about:` | worum es geht | `about:"Mira"` |
| `family:` | Familie von | `family:"Mira"` |
| `links:` | verbunden mit | `links:"Sternwarte"` |
| `rel:` | bestimmte Verbindung | `rel:"arbeitet bei=Sternwarte"` |
| `name:` `first:` `last:` | Name, Vorname, Nachname | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | Ort, Region, Land | `in:"Berlin"` |
| `lives:` | wohnt dort | `lives:"Köln"` |
| `near:` | Entfernung | `near:"Köln"<10km`, `near:me<2km` |
| `date:` | Zeit | `date:2024-06..2024-08` |
| `born:` `died:` | geboren, gestorben | `born:..1990` |
| `added:` `changed:` | hinzugefügt, geändert | `added:2026-12..` |
| `age:` | Alter | `age:20..30`, `age:>65` |
| `size:` `length:` | Größe, Dauer | `size:>5mb`, `length:<30s` |
| `label:` | Kategorie | `label:"Verein"` |
| `area:` | Bereich, mit Name oder ID | `area:"Familie"` |
| `color:` | Farbe | `color:ffcc00` |
| `format:` | Dateiendung | `format:"pdf"` |
| `is:` | Zustand | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | Reihenfolge | `sort:newest` |

## Verbinden

- Leerzeichen: beides, `kind:event in:"Berlin"`
- `|` eins von beiden: `in:"Berlin"|"Hamburg"` oder `(kind:photo | kind:video) date:2024`
- `-` davor: ohne das, `kind:org -in:"Berlin"`
- `"…"` genau diese Wörter

## Werte

- **kind:** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort:** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date:** ein Tag, Monat oder Jahr (`2024`, `2024-06`, `2024-06-21`), ein Zeitraum (`2020..2023`, `2023..`, `..2010`), jedes Jahr (`--05`, `--12-24`) oder ein Wochentag (`mon` bis `sun`)

Alle Schlüssel und feste Werte sind Englisch, egal in welcher Sprache die App ist.
