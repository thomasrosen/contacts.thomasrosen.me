---
about: Date con parti mancanti e con “≈”, e come vengono salvate.
words: data, approssimativo, circa, all’incirca, stimato, anno, mese, periodo, da, a, ISO 8601, sconosciuto
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Date approssimative

Giorno, mese e anno sono campi separati. Ciò che non sai resta vuoto. Non inventare mai nulla: solo l’anno è meglio di un falso 1 gennaio.

Tocca il giorno o il simbolo del calendario per aprire sotto un calendario. Tocca il mese per passare agli anni. Tocca di nuovo il giorno per scriverlo. Quando la data è completa, sopra il giorno c’è il giorno della settimana.

## Con “≈”

Se una data è nota solo all’incirca, “≈” accanto dice di quanto al massimo si scosta quella vera: prima (−), dopo (+) o entrambi, in giorni, settimane, mesi o anni.

Così “finito a un certo punto prima di oggi” è a = quest’anno con ≈ −.

## Come viene salvata

| Salvato | Significato |
| --- | --- |
| `2023` | nel 2023 |
| `2023-10` | nell’ottobre 2023 |
| `2023-10-04` | il 4 ottobre 2023 |
| `--10-04` | ogni anno il 4 ottobre, anno sconosciuto |
| `2023-10-04T21:00` | con l’ora, solo per gli eventi e la scadenza delle attività |

Con “≈”: `+2` fino a 2 anni dopo, `-5` fino a 5 anni prima, `+2/-5` entrambi. Mesi con `m` (`+3m`), giorni con `d`, ore con `h`.

## Da e a

Da e a hanno bisogno di un anno. Un’informazione senza fine vale ancora. Gli orari sono sempre quelli del luogo.
