---
about: The exact notation for searches, with all keys.
words: search language, syntax, operators, keys, formal, kind, date, near, brackets, exact, advanced
tools: search
see: search, dates
---
# Search Language

Every sentence in the search field is translated into this notation. You can also type it directly, alone or mixed with words.

| Key | Meaning | Example |
| --- | --- | --- |
| `kind:` | what it is | `kind:photo` |
| `with:` | who is there or in it | `with:"Mira"` |
| `made:` | who made it | `made:"Mira"` |
| `about:` | what it is about | `about:"Mira"` |
| `family:` | family of | `family:"Mira"` |
| `links:` | connected with | `links:"Observatory"` |
| `rel:` | a certain connection | `rel:"works at=Observatory"` |
| `name:` `first:` `last:` | name, first name, surname | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | town, region, country | `in:"Berlin"` |
| `lives:` | lives there | `lives:"Cologne"` |
| `near:` | distance | `near:"Cologne"<10km`, `near:me<2km` |
| `date:` | time | `date:2024-06..2024-08` |
| `born:` `died:` | born, died | `born:..1990` |
| `added:` `changed:` | added, changed | `added:2026-12..` |
| `age:` | age | `age:20..30`, `age:>65` |
| `size:` `length:` | size, duration | `size:>5mb`, `length:<30s` |
| `label:` | label | `label:"Club"` |
| `area:` | area, by name or ID | `area:"Family"` |
| `color:` | colour | `color:ffcc00` |
| `format:` | file extension | `format:"pdf"` |
| `is:` | state | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | order | `sort:newest` |

## Combining

- Space: both, `kind:event in:"Berlin"`
- `|` either of them: `in:"Berlin"|"Hamburg"` or `(kind:photo | kind:video) date:2024`
- `-` before it: without it, `kind:org -in:"Berlin"`
- `"…"` exactly these words

## Values

- **kind:** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort:** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date:** a day, month or year (`2024`, `2024-06`, `2024-06-21`), a period (`2020..2023`, `2023..`, `..2010`), every year (`--05`, `--12-24`) or a day of the week (`mon` to `sun`)

All keys and fixed values are English, whatever language the app is in.
