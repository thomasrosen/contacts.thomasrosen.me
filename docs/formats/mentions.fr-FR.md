---
about: Associer dans les textes des personnes et tout le reste, avec @{ID} et @{ID|mots}.
words: mention, mentionner, @, associer, lien, ID, nom, référence, accolades, compte rendu, mentionné dans le texte, automatique
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Mentions

Dans les textes, notes et faits, on peut associer chaque personne, organisation, lieu, événement, chose et fichier. En écrivant, « @ » ouvre le choix. Le symbole de la chaîne associe les mots sélectionnés.

## Comment c’est dans le texte

- `@{k7Rm2xP}` montre le nom tel qu’il est maintenant
- `@{k7Rm2xP|son frère}` montre tes propres mots « son frère »
- `@{k7Rm2xP,m4Tq9wZ|ses parents}` sont des mots qui en désignent plusieurs
- `!@{k7Rm2xP}` en début de ligne montre un fichier sur place, par exemple une image en entier

## Ce que l’app trouve toute seule

Elle reconnaît personnes, organisations, lieux, événements, choses, autres fichiers, téléphones, e-mails, dates et heures.

- **Sûrs** sont les noms complets. Un prénom seul n’est le plus souvent qu’une suggestion à confirmer
- **Textes et comptes rendus :** « Associer tous les sûrs » sous « Mentionné dans le texte » place les liens. Le texte ne change pas
- **Les nouvelles transcriptions** et les textes d’une IA connectée sont associés aussitôt
- **Les [recettes](help:recipes)** sont associées toutes seules à la lecture
- **Photos, vidéos et PDF :** le texte lu dedans est associé quand on le regarde, le fichier reste comme il est

## Bon à savoir

- L’ID est tout en bas de chaque page, avec un bouton pour le copier
- `|`, `}`, `,` et `\` reçoivent un `\` devant eux s’ils font partie des mots ou de l’ID
- Devant les mots se trouve une petite image de la personne ou de l’organisation, pour un lieu son symbole rond. Une chose n’en a pas
- Les lieux qui ne figurent que dans des adresses s’écrivent ainsi : `@{adr:locality\|DE\|Köln}`
- Si le fichier est ouvert ailleurs, les signes y restent et valent encore ensuite

Si quelqu’un est renommé, le nom change partout où il y a `@{ID}`. Tes propres mots restent.

Chaque page dit dans quels textes quelqu’un ou quelque chose est mentionné, les fichiers aussi.
