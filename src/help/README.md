# Hilfe

Kurze Dokumente über die App. Jedes erklärt eine Sache, und niemand kann sie in der App ändern. Sie stehen in der Suche, hinter den Knöpfen mit dem Fragezeichen (`HelpButton`) und unter Einstellungen > Hilfe. Eine KI liest dieselben über `get_help`.

## Neues Dokument

Nur eine Datei je Sprache, sonst nichts: `<Ordner>/<id>.de-DE.md`, `<Ordner>/<id>.en-GB.md` und so weiter für alle Sprachen aus `src/i18n/texts.json`. Der Ordner ist die Gruppe (`basics`, `search`, `files`, `formats`, `connect`).

```
---
about: Ein Satz, was darin steht. So wählt eine KI aus, was sie liest.
words: andere, Wörter, unter denen man es sucht
tools: add_transcript, name_speaker
see: recordings, markdown
---
# Titel

Text
```

- `tools` (Aktionen der API) und `see` (andere Dokumente) können fehlen, die anderen beiden nicht.
- Erlaubt sind Überschriften ab `##`, Listen, Tabellen, Code, fett, kursiv und Links. `[Wörter](help:transcripts)` führt zu einem anderen Dokument.
- Knopf an der passenden Stelle: `<HelpButton id="transcripts" />`.

## Was hineingehört

- Nur, was es wirklich schon gibt. Auch, was nicht geht: Danach fragen Menschen und KIs am meisten.
- Eine Sache je Dokument, etwa 100 bis 250 Wörter. Wird es länger, sind es zwei.
- Formate so genau, dass man danach schreiben kann, mit einem Beispiel.
- Kein Code, keine Dateinamen aus dem Programm. Ton wie in `src/i18n/STYLE.md`.
- Beispiele sind erfunden (Mira, Jonas), nie aus dem echten Adressbuch.
- Ändert sich, was die App tut, ändert sich das Dokument im selben Pull Request, in allen Sprachen.

`npx vitest run help` prüft alles, was sich prüfen lässt.
