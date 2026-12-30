---
about: In welchen Bereichen ein Eintrag liegt: das Quadrat am Eintrag, ihn in einen weiteren Bereich legen oder herausnehmen, wohin Neues kommt.
words: Bereich, Bereiche, Quadrat, Zeichen, Farbe, mehrere Bereiche, teilen, herausnehmen, hinzufügen, Eintrag, zweimal, Neues kommt in, Termin, Ort, Fakt, Verbindung, Kategorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Einträge in Bereichen

Was [Bereiche](help:areas) sind und wer darin was darf, steht dort. Hier geht es um den einzelnen Eintrag.

Neben jedem Eintrag und neben dem Namen steht ein kleines Quadrat in der Farbe seines Bereichs. Bei mehreren Bereichen liegen mehrere übereinander. Ein Tipp darauf öffnet die Auswahl: Ankreuzen legt den Eintrag auch in diesen Bereich, das Kreuz wegnehmen nimmt ihn dort heraus. Das Quadrat neben dem Namen gilt für alles, was dazu eingetragen ist. Es steht auch an Terminen, Orten, Fakten, Verbindungen und Kategorien. In der Auswahl zeigt ein Symbol, was du im Bereich darfst: lesen, bearbeiten oder moderieren. Wo du nur liest, ist er grau.

- In einem Bereich bleibt ein Eintrag immer. Wer ihn überall heraushaben will, löscht ihn.
- Wer jemanden aus einem Bereich nimmt, löscht damit, was nur dort eingetragen ist.
- Wer mehrere Bereiche eines Eintrags sieht, sieht ihn einmal, und eine Änderung gilt in allen. Wer nur einen sieht, ändert nur dort. Dann steht er für die anderen zweimal da.
- Eine einzelne Telefonnummer in einem Bereich, in dem der Name nicht steht, zeigt die Person dort ohne Namen.
- Wer nur in einem Bereich ist, sieht keine Quadrate.
- Mehrere auf einmal: Personen auswählen. Ihr Menü hat „Bereiche“, mit „Neuer Bereich“ am Ende. Ein Haken heißt, dass alle darin sind. Haken setzen legt alle hinein, Haken wegnehmen nimmt alle heraus. Sind nur einige darin, steht das dabei, und „Herausnehmen“ gilt für diese. Wie das mit der Maus geht: [Bereiche im Graphen](help:area-graph). Was mit den Verbindungen passiert: [Verbindungen in Bereichen](help:area-links).

Eine KI fragt mit `get_areas_of`, wo etwas liegt, und ändert es mit `add_to_area` und `take_out_of_area`: ohne `field` für alles, was dazu eingetragen ist, mit `field` für einen Eintrag.

## Wohin Neues kommt

Ein Eintrag zu jemandem, der schon in Bereichen steht, in denen du bearbeitest, kommt in alle diese Bereiche. Eine neue Verbindung kommt in die Bereiche beider Seiten, und wer dabei neu angelegt wird, in die der anderen Seite. Was du aus einer Seite heraus anlegst, etwa einen Termin bei einer Person oder jemanden auf einem Foto, kommt in deren Bereiche. Alles andere kommt in die Bereiche, die unter „Neues kommt in“ angekreuzt sind, einer oder mehrere. Das steht im Menü „Hinzufügen“ und unter Einstellungen > Bereiche. Ohne Auswahl ist es das Adressbuch, wenn du dort bearbeitest, sonst dein eigener Bereich. Wer nur liest, trägt also in den eigenen Bereich ein.

Solange zu etwas Neuem nichts eingetragen ist, zeigt sein Quadrat, wohin die ersten Einträge kommen. Dort lässt es sich noch ändern.
