---
about: Des dates avec des parties manquantes et avec « ≈ », et comment elles sont enregistrées.
words: date, approximatif, environ, vers, circa, estimé, année, mois, période, de, jusqu’à, ISO 8601, inconnu
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Dates approximatives

Jour, mois et année sont des champs séparés. Ce que tu ne sais pas reste vide. N’invente jamais rien : l’année seule vaut mieux qu’un faux 1er janvier.

Touche le jour ou le symbole du calendrier pour ouvrir un calendrier en dessous. Touche le mois pour aller aux années. Touche encore le jour pour le saisir. Quand la date est complète, le jour de la semaine est au-dessus du jour.

## Avec « ≈ »

Si une date n’est connue qu’à peu près, « ≈ » à côté dit de combien la vraie s’écarte au plus : avant (−), après (+) ou les deux, en jours, semaines, mois ou années.

« Terminé à un moment avant aujourd’hui » est donc jusqu’à = cette année avec ≈ −.

## Comment c’est enregistré

| Enregistré | Signification |
| --- | --- |
| `2023` | en 2023 |
| `2023-10` | en octobre 2023 |
| `2023-10-04` | le 4 octobre 2023 |
| `--10-04` | chaque année le 4 octobre, année inconnue |
| `2023-10-04T21:00` | avec l’heure, seulement pour les événements et l’échéance des tâches |

Pour « ≈ » : `+2` jusqu’à 2 ans après, `-5` jusqu’à 5 ans avant, `+2/-5` les deux. Mois avec `m` (`+3m`), jours avec `d`, heures avec `h`.

## De et jusqu’à

De et jusqu’à ont besoin d’une année. Une information sans fin vaut encore. Les heures sont toujours celles du lieu.
