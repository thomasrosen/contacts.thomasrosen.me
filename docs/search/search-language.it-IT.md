---
about: La notazione esatta per le ricerche, con tutte le chiavi.
words: linguaggio di ricerca, sintassi, operatori, chiavi, formale, kind, date, near, parentesi, esatto, avanzato
tools: search
see: search, dates
---
# Linguaggio di ricerca

Ogni frase nel campo di ricerca viene tradotta in questa notazione. Puoi anche scriverla direttamente, da sola o mista a parole.

| Chiave | Significato | Esempio |
| --- | --- | --- |
| `kind:` | cos’è | `kind:photo` |
| `with:` | chi c’è | `with:"Mira"` |
| `made:` | chi l’ha fatto | `made:"Mira"` |
| `about:` | di cosa si tratta | `about:"Mira"` |
| `family:` | famiglia di | `family:"Mira"` |
| `links:` | collegato con | `links:"Osservatorio"` |
| `rel:` | un certo collegamento | `rel:"works at=Osservatorio"` |
| `name:` `first:` `last:` | nome, nome di battesimo, cognome | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | città, regione, paese | `in:"Berlin"` |
| `lives:` | abita lì | `lives:"Köln"` |
| `near:` | distanza | `near:"Köln"<10km`, `near:me<2km` |
| `date:` | tempo | `date:2024-06..2024-08` |
| `born:` `died:` | nascita, morte | `born:..1990` |
| `added:` `changed:` | aggiunto, modificato | `added:2026-12..` |
| `age:` | età | `age:20..30`, `age:>65` |
| `size:` `length:` | dimensione, durata | `size:>5mb`, `length:<30s` |
| `label:` | categoria | `label:"Club"` |
| `area:` | area, per nome o ID | `area:"Famiglia"` |
| `color:` | colore | `color:ffcc00` |
| `format:` | estensione | `format:"pdf"` |
| `is:` | stato | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | ordine | `sort:newest` |

## Combinare

- Spazio: entrambi, `kind:event in:"Berlin"`
- `|` uno dei due: `in:"Berlin"|"Hamburg"` o `(kind:photo | kind:video) date:2024`
- `-` davanti: senza, `kind:org -in:"Berlin"`
- `"…"` esattamente queste parole

## Valori

- **kind:** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort:** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date:** un giorno, mese o anno (`2024`, `2024-06`, `2024-06-21`), un periodo (`2020..2023`, `2023..`, `..2010`), ogni anno (`--05`, `--12-24`) o un giorno della settimana (da `mon` a `sun`)

Tutte le chiavi e i valori fissi sono in inglese, qualunque sia la lingua dell’app.
