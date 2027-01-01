---
about: Daten mit fehlenden Teilen und mit „≈“, und wie sie gespeichert werden.
words: Datum, ungefähr, circa, geschätzt, Jahr, Monat, Zeitraum, Von, Bis, ISO 8601, unbekannt
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Ungefähre Daten

Tag, Monat und Jahr sind einzelne Felder. Was man nicht weiß, bleibt leer. Nie etwas erfinden: Nur das Jahr ist besser als ein falscher 1. Januar.

Ein Tipp auf den Tag oder das Kalender-Symbol öffnet darunter einen Kalender. Ein Tipp auf den Monat darüber führt zu den Jahren. Noch ein Tipp auf den Tag, und man kann ihn tippen. Ist das Datum vollständig, steht über dem Tag der Wochentag.

## Mit „≈“

Ist ein Datum nur ungefähr bekannt, sagt „≈“ daneben, wie weit das echte höchstens weg ist: früher (−), später (+) oder beides, in Tagen, Wochen, Monaten oder Jahren.

„Irgendwann vor heute vorbei“ ist also Bis = dieses Jahr mit ≈ −.

## Wie es gespeichert wird

| Gespeichert | Bedeutung |
| --- | --- |
| `2023` | im Jahr 2023 |
| `2023-10` | im Oktober 2023 |
| `2023-10-04` | am 4. Oktober 2023 |
| `--10-04` | jedes Jahr am 4. Oktober, Jahr unbekannt |
| `2023-10-04T21:00` | mit Uhrzeit, nur bei Terminen und „Fällig“ von Tasks |

Für „≈“: `+2` bis zu 2 Jahre später, `-5` bis zu 5 Jahre früher, `+2/-5` beides. Monate mit `m` (`+3m`), Tage mit `d`, Stunden mit `h`.

## Von und Bis

Von und Bis brauchen ein Jahr. Eine Angabe ohne Bis gilt noch. Uhrzeiten sind immer die am Ort.
