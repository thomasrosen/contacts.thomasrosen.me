---
about: Wie ein Transkript geschrieben wird, mit Zeit und wer spricht.
words: Transkript, schreiben, schreibe, Format, Abschrift, Sprecher, Zeit, Zeitstempel, Untertitel, Audio, Protokoll, Interview
tools: add_transcript, add_file, change_media, name_speaker
see: recordings, markdown, mentions
---
# Transkripte

Ein Transkript ist ein eigenes [Dokument](help:markdown), das zu einer Aufnahme oder einem Video gehört. Es ist eine Liste. Vor jedem Eintrag steht die Stelle der Aufnahme, danach fett, wer spricht:

```
- 0:04 **Mira:** Schön, dass du da bist.
- 0:09 **@{k7Rm2xP|Jonas}:** Danke für die Einladung.
- 1:02:15 **Sprecher 3:** Noch jemand Tee?
```

- **Zeit:** Minuten und Sekunden, ab einer Stunde `1:02:15`. Ein Tipp darauf spielt die Stelle ab
- **Name:** fett mit Doppelpunkt. Er kann mit einer Person [verknüpft](help:mentions) sein
- Zeit oder Name dürfen fehlen
- Text ohne Liste dazwischen bleibt eigener Text
- Mehrere Zeilen eines Eintrags sind um zwei Leerzeichen eingerückt

Neue Zeile, sobald jemand anderes spricht, sonst etwa alle 30 Sekunden.

Wen ein neues Transkript mit ganzem Namen nennt, ist darin gleich [verknüpft](help:mentions). Bei älteren geht das mit „Alle sicheren verknüpfen“.

## Wort für Wort mitlesen

Hat ein Modell auf dem [eigenen Server](help:servers) das Transkript geschrieben, leuchtet beim Abspielen das Wort auf, das gerade fällt. Das geht auch noch, wenn Wörter verbessert wurden. Bei selbst geschriebenen Transkripten ist nur der Eintrag markiert.

## Unbekannte Sprecher

„Sprecher 1“ und „Sprecher 2“ stehen für Stimmen ohne Namen. Über dem Transkript fragt die App, wer das ist, und ändert den Namen dann überall.

## Älteres Format

Früher waren es Absätze wie `[1:12 Mira] Text`. Sie gelten weiter und müssen nicht geändert werden.
