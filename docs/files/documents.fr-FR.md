---
about: Quels fichiers l’app affiche, lit et fouille.
words: couleurs, fichier, document, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, journal, code, type de fichier, format, envoyer, taille, extension
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: views, stacks, markdown, tables, transcripts, mentions
---
# Fichiers

La [vue](help:views) « Fichiers » montre tout ce qui est dans la bibliothèque, aussi photos, vidéos et recettes. Ils sont sur des [piles](help:stacks). Ajoute des fichiers avec le plus ou glisse-les dans la fenêtre. Tout type de fichier peut être gardé. Ce que l’app peut en faire :

| Type de fichier | Voir | Chercher dedans | Modifier |
| --- | --- | --- | --- |
| Texte, Markdown | oui | oui | oui |
| JSON, YAML, XML, HTML, journaux, code | comme texte en couleurs | oui | non |
| CSV, TSV | comme tableau | oui | oui |
| Excel (.xlsx) | première feuille comme tableau | non | non |
| PDF | oui | oui, aussi numérisés | non |
| Word (.docx), OpenDocument (.odt) | le texte seul | oui | non |
| Photo, vidéo | oui | texte dans l’image | pivoter |
| Enregistrement | écouter | sa transcription | non |
| tout autre | télécharger et ouvrir | non | non |

En savoir plus : [textes](help:markdown), [tableaux](help:tables), [enregistrements](help:recordings).

## Bon à savoir

- Les gros fichiers sont affichés et fouillés en entier : jusqu’à 200 Mo affichés, les 12 premiers millions de caractères fouillés
- Les fichiers texte de plus de 1 Mo peuvent seulement être vus, pas modifiés
- Un fichier à l’extension inconnue montre son texte s’il ne contient que du texte
- Les personnes dont le nom complet figure dans un document lui sont associées toutes seules. Les autres sont sous « Mentionné dans le texte », à confirmer
- Sous chaque texte figurent ce à quoi il appartient, qui l’a écrit et quand, et son [espace](help:areas)
- Si un document en mentionne un autre, tu peux les [associer](help:mentions). Celui qui est mentionné affiche alors « Apparaît dans »
- Plusieurs personnes peuvent modifier textes et tableaux CSV en même temps. Les versions antérieures restent
- Un fichier peut être la [source](help:sources) d’une information
- Une IA connectée peut ajouter des fichiers jusqu’à 5 Mo
