---
about: Data s chybějícími částmi a s „≈“ a jak se ukládají.
words: datum, přibližně, asi, kolem, circa, odhad, rok, měsíc, období, od, do, ISO 8601, neznámé
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Přibližná data

Den, měsíc a rok jsou samostatná pole. Co nevíš, zůstane prázdné. Nikdy si nic nevymýšlej: samotný rok je lepší než nesprávný 1. leden.

Klepnutím na den nebo na symbol kalendáře se pod ním otevře kalendář. Klepnutím na měsíc v něm se dostaneš k rokům. Dalším klepnutím na den ho můžeš napsat. Když je datum úplné, je nad dnem den v týdnu.

## S „≈“

Zná-li se datum jen přibližně, „≈“ vedle něj říká, o kolik se skutečné nejvýš liší: dříve (−), později (+) nebo obojí, ve dnech, týdnech, měsících nebo letech.

„Skončilo někdy před dneškem“ je tedy do = letošní rok s ≈ −.

## Jak se to ukládá

| Uloženo | Význam |
| --- | --- |
| `2023` | v roce 2023 |
| `2023-10` | v říjnu 2023 |
| `2023-10-04` | 4. října 2023 |
| `--10-04` | každý rok 4. října, rok neznámý |
| `2023-10-04T21:00` | s časem, jen u událostí a termínů úkolů |

U „≈“: `+2` až o 2 roky později, `-5` až o 5 let dříve, `+2/-5` obojí. Měsíce s `m` (`+3m`), dny s `d`, hodiny s `h`.

## Od a do

Od a do potřebují rok. Údaj bez konce stále platí. Časy jsou vždy podle daného místa.
