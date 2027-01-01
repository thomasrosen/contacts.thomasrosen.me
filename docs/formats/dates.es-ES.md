---
about: Fechas con partes que faltan y con “≈”, y cómo se guardan.
words: fecha, aproximado, alrededor de, circa, estimado, año, mes, período, desde, hasta, ISO 8601, desconocido
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Fechas aproximadas

Día, mes y año son campos separados. Lo que no sabes queda vacío. Nunca inventes nada: solo el año es mejor que un 1 de enero falso.

Toca el día o el símbolo del calendario para abrir debajo un calendario. Toca en él el mes para ir a los años. Toca el día otra vez para escribirlo. Cuando la fecha está completa, el día de la semana aparece sobre el día.

## Con “≈”

Si una fecha solo se conoce aproximadamente, “≈” al lado dice cuánto se aleja como mucho la real: antes (−), después (+) o ambos, en días, semanas, meses o años.

Así, “terminó en algún momento antes de hoy” es hasta = este año con ≈ −.

## Cómo se guarda

| Guardado | Significado |
| --- | --- |
| `2023` | en 2023 |
| `2023-10` | en octubre de 2023 |
| `2023-10-04` | el 4 de octubre de 2023 |
| `--10-04` | cada año el 4 de octubre, año desconocido |
| `2023-10-04T21:00` | con hora, solo en eventos y vencimientos de tareas |

Con “≈”: `+2` hasta 2 años después, `-5` hasta 5 años antes, `+2/-5` ambos. Meses con `m` (`+3m`), días con `d`, horas con `h`.

## Desde y hasta

Desde y hasta necesitan un año. Un dato sin final sigue valiendo. Las horas son siempre las del lugar.
