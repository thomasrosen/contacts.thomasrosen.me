---
about: Welche Dateien die App zeigt, liest und durchsucht.
words: Syntax, Farben, Datei, Dokument, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, Log, Code, Dateityp, Format, hochladen, Upload, Größe, Dateiendung
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: views, stacks, markdown, tables, transcripts, mentions
---
# Dateien

Die [Ansicht](help:views) „Dateien“ zeigt alles aus der Bibliothek, auch Fotos, Videos und Rezepte. Sie liegen in [Stapeln](help:stacks). Hinzufügen geht über das Plus oder mit Ziehen ins Fenster. Jeder Dateityp lässt sich aufheben. Was die App damit kann:

| Dateityp | Ansehen | Suchen im Inhalt | Ändern |
| --- | --- | --- | --- |
| Text, Markdown | ja | ja | ja |
| JSON, YAML, XML, HTML, Logs, Code | als Text mit Farben | ja | nein |
| CSV, TSV | als Tabelle | ja | ja |
| Excel (.xlsx) | erstes Blatt als Tabelle | nein | nein |
| PDF | ja | ja, auch eingescannt | nein |
| Word (.docx), OpenDocument (.odt) | nur der Text | ja | nein |
| Foto, Video | ja | Text im Bild | drehen |
| Aufnahme | abspielen | ihr Transkript | nein |
| alles andere | laden und öffnen | nein | nein |

Mehr dazu: [Texte](help:markdown), [Tabellen](help:tables), [Aufnahmen](help:recordings).

## Gut zu wissen

- Große Dateien sind ganz zu sehen und zu durchsuchen: gezeigt werden bis 200 MB, durchsucht die ersten 12 Millionen Zeichen
- Textdateien über 1 MB lassen sich nur ansehen, nicht ändern
- Eine Datei mit unbekannter Endung zeigt ihren Text, wenn nur Text darin steht
- Personen, deren ganzer Name in einem Dokument steht, werden von selbst damit verknüpft. Anderes steht unter „Im Text genannt“ zum Bestätigen
- Unter jedem Text steht, wozu er gehört, wer ihn wann geschrieben hat und in welchem [Bereich](help:areas) er liegt
- Nennt ein Dokument ein anderes, lassen sie sich [verknüpfen](help:mentions). Beim genannten steht dann „Kommt vor in“
- Texte und CSV-Tabellen können mehrere zugleich bearbeiten. Frühere Fassungen bleiben
- Eine Datei kann die [Quelle](help:sources) einer Angabe sein
- Eine verbundene KI kann Dateien bis 5 MB hinzufügen
