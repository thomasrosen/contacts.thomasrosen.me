---
about: In welchen Bereichen ein Eintrag liegt: das Quadrat am Eintrag, ihn in einen weiteren Bereich legen oder herausnehmen, wohin Neues kommt.
words: Bereich, Bereiche, Quadrat, Zeichen, Farbe, mehrere Bereiche, teilen, herausnehmen, hinzufügen, Eintrag, zweimal, Neues kommt in, Termin, Ort, Fakt, Verbindung, Kategorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Einträge in Bereichen

Alles liegt in [Bereichen](help:areas). Hier geht es um den einzelnen Eintrag.

Neben jedem Eintrag und neben dem Namen steht ein kleines Quadrat in der Farbe seines Bereichs. Bei mehreren Bereichen liegen mehrere übereinander. Ein Tipp darauf öffnet die Auswahl: Ankreuzen legt den Eintrag auch in diesen Bereich, den Haken wegnehmen nimmt ihn dort heraus. Das Quadrat neben dem Namen gilt für alles, was dazu eingetragen ist. Es steht auch an Terminen, Orten, Fakten, Verbindungen und Kategorien. In der Auswahl zeigt ein Symbol, was du im Bereich darfst: lesen, bearbeiten oder moderieren. Wo du nur liest, ist er grau.

- Ein Eintrag liegt immer in mindestens einem Bereich. Zum Umziehen kreuzt du erst den neuen an und wählst dann den alten ab. Ganz weg ist er nur, wenn du ihn löschst.
- Was zu jemandem nur in dem Bereich eingetragen ist, aus dem du die Person nimmst, bleibt dort. Statt des Hakens steht dann ein Strich.
- Wer mehrere Bereiche eines Eintrags sieht, sieht ihn einmal, und eine Änderung gilt in allen. Wer nur einen sieht, ändert nur dort. Dann steht er für die anderen zweimal da.
- Eine einzelne Telefonnummer in einem Bereich, in dem der Name nicht steht, zeigt die Person dort ohne Namen.
- Wer nur in einem Bereich ist, sieht keine Quadrate.
- Mehrere auf einmal: Personen auswählen, im Menü „Bereiche“ öffnen. Haken: alle sind darin, Strich: nur einige oder nur ein Teil. Ein Klick legt alle hinein oder nimmt alle heraus.
- Ein Klick gilt erst nach einer Sekunde oder wenn das Menü zugeht. Bis dahin nimmst du ihn mit einem weiteren zurück.
- Ein Bereich, in dem du nichts siehst, steht nicht in der Liste, außer du gehörst dazu.

Eine KI fragt mit `get_areas_of`, wo etwas liegt, und ändert es mit `add_to_area` und `take_out_of_area`: ohne `field` für alles, was dazu eingetragen ist, mit `field` für einen Eintrag.

## Wohin Neues kommt

Ein Eintrag zu jemandem, der schon in Bereichen steht, in denen du bearbeitest, kommt in alle diese Bereiche. Eine neue Verbindung kommt in die Bereiche beider Seiten, und wer dabei neu angelegt wird, in die der anderen Seite. Was du aus einer Seite heraus anlegst, etwa einen Termin bei einer Person oder jemanden auf einem Foto, kommt in deren Bereiche. Alles andere kommt in die Bereiche, die unter „Neues kommt in“ angekreuzt sind, einer oder mehrere. Das steht im Menü „Hinzufügen“ und unter Einstellungen > Bereiche. Ohne Auswahl ist es das Adressbuch, wenn du dort bearbeitest, sonst dein eigener Bereich. Wer nur liest, trägt also in den eigenen Bereich ein.

Solange zu etwas Neuem nichts eingetragen ist, zeigt sein Quadrat, wohin die ersten Einträge kommen. Dort lässt es sich noch ändern.
