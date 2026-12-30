---
about: La notación exacta para las búsquedas, con todas las claves.
words: lenguaje de búsqueda, sintaxis, operadores, claves, formal, kind, date, near, paréntesis, exacto, avanzado
tools: search
see: search, dates
---
# Lenguaje de búsqueda

Cada frase del campo de búsqueda se traduce a esta notación. También puedes escribirla directamente, sola o mezclada con palabras.

| Clave | Significado | Ejemplo |
| --- | --- | --- |
| `kind:` | qué es | `kind:photo` |
| `with:` | quién está o sale | `with:"Mira"` |
| `made:` | quién lo hizo | `made:"Mira"` |
| `about:` | de qué trata | `about:"Mira"` |
| `family:` | familia de | `family:"Mira"` |
| `links:` | conectado con | `links:"Observatorio"` |
| `rel:` | una conexión determinada | `rel:"works at=Observatorio"` |
| `name:` `first:` `last:` | nombre, nombre de pila, apellido | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | ciudad, región, país | `in:"Berlin"` |
| `lives:` | vive ahí | `lives:"Köln"` |
| `near:` | distancia | `near:"Köln"<10km`, `near:me<2km` |
| `date:` | tiempo | `date:2024-06..2024-08` |
| `born:` `died:` | nacimiento, fallecimiento | `born:..1990` |
| `added:` `changed:` | añadido, modificado | `added:2026-12..` |
| `age:` | edad | `age:20..30`, `age:>65` |
| `size:` `length:` | tamaño, duración | `size:>5mb`, `length:<30s` |
| `label:` | categoría | `label:"Club"` |
| `area:` | área, por nombre o ID | `area:"Familia"` |
| `color:` | color | `color:ffcc00` |
| `format:` | extensión | `format:"pdf"` |
| `is:` | estado | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | orden | `sort:newest` |

## Combinar

- Espacio: ambos, `kind:event in:"Berlin"`
- `|` uno de los dos: `in:"Berlin"|"Hamburg"` o `(kind:photo | kind:video) date:2024`
- `-` delante: sin ello, `kind:org -in:"Berlin"`
- `"…"` exactamente estas palabras

## Valores

- **kind:** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort:** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date:** un día, mes o año (`2024`, `2024-06`, `2024-06-21`), un período (`2020..2023`, `2023..`, `..2010`), cada año (`--05`, `--12-24`) o un día de la semana (`mon` a `sun`)

Todas las claves y los valores fijos están en inglés, sea cual sea el idioma de la app.
