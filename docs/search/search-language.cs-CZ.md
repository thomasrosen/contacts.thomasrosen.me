---
about: Přesný zápis hledání se všemi klíči.
words: vyhledávací jazyk, syntaxe, operátory, klíče, formálně, kind, date, near, závorky, přesně, pokročilé
tools: search
see: search, dates
---
# Vyhledávací jazyk

Každá věta ve vyhledávacím poli se překládá do tohoto zápisu. Můžeš ho psát i přímo, samotný nebo smíchaný se slovy.

| Klíč | Význam | Příklad |
| --- | --- | --- |
| `kind:` | co to je | `kind:photo` |
| `with:` | kdo tam je | `with:"Mira"` |
| `made:` | kdo to vytvořil | `made:"Mira"` |
| `about:` | o čem to je | `about:"Mira"` |
| `family:` | rodina osoby | `family:"Mira"` |
| `links:` | propojeno s | `links:"Hvězdárna"` |
| `rel:` | určitá vazba | `rel:"works at=Hvězdárna"` |
| `name:` `first:` `last:` | jméno, křestní jméno, příjmení | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | město, kraj, země | `in:"Berlin"` |
| `lives:` | bydlí tam | `lives:"Köln"` |
| `near:` | vzdálenost | `near:"Köln"<10km`, `near:me<2km` |
| `date:` | čas | `date:2024-06..2024-08` |
| `born:` `died:` | narození, úmrtí | `born:..1990` |
| `added:` `changed:` | přidáno, změněno | `added:2026-12..` |
| `age:` | věk | `age:20..30`, `age:>65` |
| `size:` `length:` | velikost, délka | `size:>5mb`, `length:<30s` |
| `label:` | kategorie | `label:"Club"` |
| `area:` | oblast, názvem nebo ID | `area:"Rodina"` |
| `color:` | barva | `color:ffcc00` |
| `format:` | přípona | `format:"pdf"` |
| `is:` | stav | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | pořadí | `sort:newest` |

## Kombinování

- Mezera: obojí, `kind:event in:"Berlin"`
- `|` jedno z nich: `in:"Berlin"|"Hamburg"` nebo `(kind:photo | kind:video) date:2024`
- `-` před tím: bez toho, `kind:org -in:"Berlin"`
- `"…"` přesně tato slova

## Hodnoty

- **kind:** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort:** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date:** den, měsíc nebo rok (`2024`, `2024-06`, `2024-06-21`), období (`2020..2023`, `2023..`, `..2010`), každý rok (`--05`, `--12-24`) nebo den v týdnu (`mon` až `sun`)

Všechny klíče a pevné hodnoty jsou anglicky, ať je aplikace v jakémkoli jazyce.
