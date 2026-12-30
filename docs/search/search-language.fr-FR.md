---
about: L’écriture exacte des recherches, avec toutes les clés.
words: langage de recherche, syntaxe, opérateurs, clés, formel, kind, date, near, parenthèses, exact, avancé
tools: search
see: search, dates
---
# Langage de recherche

Chaque phrase dans le champ de recherche est traduite dans cette écriture. Tu peux aussi la taper directement, seule ou mêlée à des mots.

| Clé | Signification | Exemple |
| --- | --- | --- |
| `kind:` | ce que c’est | `kind:photo` |
| `with:` | qui est là ou dessus | `with:"Mira"` |
| `made:` | qui l’a fait | `made:"Mira"` |
| `about:` | de quoi il s’agit | `about:"Mira"` |
| `family:` | famille de | `family:"Mira"` |
| `links:` | en relation avec | `links:"Observatoire"` |
| `rel:` | une relation précise | `rel:"works at=Observatoire"` |
| `name:` `first:` `last:` | nom, prénom, nom de famille | `first:Mira`, `last:A..G`, `name:St*` |
| `in:` | ville, région, pays | `in:"Berlin"` |
| `lives:` | y habite | `lives:"Köln"` |
| `near:` | distance | `near:"Köln"<10km`, `near:me<2km` |
| `date:` | temps | `date:2024-06..2024-08` |
| `born:` `died:` | naissance, décès | `born:..1990` |
| `added:` `changed:` | ajouté, modifié | `added:2026-12..` |
| `age:` | âge | `age:20..30`, `age:>65` |
| `size:` `length:` | taille, durée | `size:>5mb`, `length:<30s` |
| `label:` | catégorie | `label:"Club"` |
| `area:` | espace, par nom ou ID | `area:"Famille"` |
| `color:` | couleur | `color:ffcc00` |
| `format:` | extension | `format:"pdf"` |
| `is:` | état | `is:core`, `is:trash`, `is:unassigned` |
| `sort:` | ordre | `sort:newest` |

## Combiner

- Espace : les deux, `kind:event in:"Berlin"`
- `|` l’un ou l’autre : `in:"Berlin"|"Hamburg"` ou `(kind:photo | kind:video) date:2024`
- `-` devant : sans cela, `kind:org -in:"Berlin"`
- `"…"` exactement ces mots

## Valeurs

- **kind :** `person`, `org`, `place`, `event`, `fact`, `topic`, `photo`, `video`, `audio`, `pdf`, `table`, `text`, `note`, `document`, `birthday`, `anniversary`, `death`, `holiday`
- **sort :** `name`, `last`, `changed`, `added`, `relevant`, `newest`, `oldest`
- **date :** un jour, un mois ou une année (`2024`, `2024-06`, `2024-06-21`), une période (`2020..2023`, `2023..`, `..2010`), chaque année (`--05`, `--12-24`) ou un jour de la semaine (`mon` à `sun`)

Toutes les clés et les valeurs fixes sont en anglais, quelle que soit la langue de l’app.
