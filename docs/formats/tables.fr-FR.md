---
about: Comment CSV, TSV et Excel sont lus et ce que montre l’analyse.
words: tableau, feuille de calcul, CSV, TSV, Excel, xlsx, colonne, ligne, statistiques, analyse, graphique, relevé de compteur, total
tools: add_file, get_media, replace_text
see: documents, notes
---
# Tableaux

CSV, TSV et Excel (.xlsx, seulement la première feuille) s’affichent comme tableau. CSV et TSV peuvent être modifiés : toucher des cellules, ajouter des lignes ou tout changer d’un coup sous « Texte ».

## Comment est fait un fichier CSV

```
Date,Compteur,Note
2026-01-31,14230,
2026-02-28,14391,"Chauffage, réglé à nouveau"
```

- La première ligne nomme les colonnes
- S’il y a un séparateur ou un retour à la ligne dans une cellule, elle va entre guillemets
- Les dates, le plus sûr est `2026-01-31`

## Colonnes

L’app devine ce qu’est une colonne : texte, nombre, date, durée, personne, organisation, oui/non ou lien. On peut le changer dans le menu de la colonne.

- **Personne** et **organisation** associent les noms au carnet d’adresses
- **Relevé de compteur** est un nombre qui monte toujours. C’est alors l’augmentation qui compte, donc la consommation
- **Ignorer** laisse une colonne hors de l’analyse

## Analyse

Totaux, moyennes, l’évolution par année et par mois, les jours de la semaine et le plus fréquent. Un clic sur une barre limite tout à elle.

Il n’y a pas de formules, et on ne peut pas associer plusieurs tableaux entre eux.
