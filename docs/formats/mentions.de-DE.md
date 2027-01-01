---
about: Personen und alles andere in Texten verknüpfen, mit @{ID} und @{ID|Wörter}.
words: Erwähnung, @, verknüpfen, Link, ID, nennen, verlinken, Klammer, Protokoll, im Text genannt, automatisch
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Erwähnungen

In Texten, Notizen und Fakten lässt sich jede Person, Organisation, jeder Ort, Termin, jedes Ding und jede Datei verknüpfen. Beim Schreiben öffnet „@“ die Auswahl. Das Kettensymbol verknüpft Wörter, die markiert sind.

## So steht es im Text

- `@{k7Rm2xP}` zeigt den Namen, wie er gerade ist
- `@{k7Rm2xP|ihr Bruder}` zeigt die eigenen Wörter „ihr Bruder“
- `@{k7Rm2xP,m4Tq9wZ|ihre Eltern}` sind Wörter, die mehrere meinen
- `!@{k7Rm2xP}` am Anfang einer Zeile zeigt eine Datei gleich dort, ein Bild zum Beispiel groß

## Was die App selbst findet

Sie erkennt Personen, Organisationen, Orte, Termine, Dinge, andere Dateien, Telefonnummern, E-Mail-Adressen, Daten und Uhrzeiten.

- **Sicher** sind ganze Namen. Ein Vorname allein ist meist nur ein Vorschlag zum Bestätigen
- **Texte und Protokolle:** „Alle sicheren verknüpfen“ unter „Im Text genannt“ setzt die Verknüpfungen. Der Wortlaut bleibt
- **Neue Transkripte** und Texte von einer verbundenen KI sind gleich verknüpft
- **[Rezepte](help:recipes)** verknüpfen beim Lesen von selbst
- **Fotos, Videos und PDFs:** Der gelesene Text ist beim Ansehen verknüpft, die Datei bleibt, wie sie ist

## Gut zu wissen

- Die ID steht mit Kopierknopf ganz unten auf jeder Seite
- Vor `|`, `}`, `,` und `\` kommt ein `\`, wenn sie zu den Wörtern oder zur ID gehören
- Vor den Wörtern steht ein kleines Bild der Person oder Organisation, bei einem Ort sein rundes Symbol. Ein Ding hat keines
- Orte, die nur in Adressen stehen, stehen im Text so: `@{adr:locality\|DE\|Köln}`
- Ist die Datei woanders geöffnet, bleiben die Zeichen dort stehen und gelten danach weiter

Wird jemand umbenannt, ändert sich der Name bei `@{ID}` überall mit. Eigene Wörter bleiben.

Auf jeder Seite steht, in welchen Texten jemand oder etwas erwähnt wird, auch bei Dateien.
