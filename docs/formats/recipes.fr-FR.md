---
about: Comment un document devient une recette ou un mode d’emploi, et comment l’écrire pour cela.
words: recette, recettes vides, manque, mode d’emploi, cuisiner, cuire, ingrédients, matériel, étapes, portions, préparation, construire, réparer, photographié
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Recettes et modes d’emploi

Une recette est un document comme un autre, avec une catégorie pour cela, d’habitude « Recipe » ou « Instructions ». Seule la catégorie décide. Lesquelles le font, leur « Type de catégorie » le dit sous Réglages > [Catégories](help:labels). Les tiennes, comme « Pâtisserie », le peuvent aussi. Au-dessus du texte, tu passes de la vue en recette au Markdown dans lequel tu écris.

Toutes les recettes sont dans la présentation « Recettes », à choisir en haut dans la navigation. Au-dessus de la liste, tu les tries par alphabet, par date d’ajout ou par pertinence : d’abord ce que tu as le plus ouvert et modifié. Chacune dit de qui elle est (« Créé par » dans les détails) et depuis quand. Un PDF avec une telle catégorie y est aussi. Les modes d’emploi sont sous « Fichiers ».

On écrit librement, sans modèle. Écrit ainsi, tout est reconnu :

```
# Soupe de potiron

Portions: 4
Durée: 1 heure 10 minutes

De Mira, pour les soirs froids.

!@{ID}

## Ingrédients

- 800 g de @{ID|potiron}
- 2 oignons

## Préparation

1. **Revenir:** Fais revenir les oignons 5 minutes.

   !@{ID|Voilà à quoi ils doivent ressembler}
2. **Cuire:** Ajoute le potiron, laisse cuire 25 minutes.

Source: @{ID}
```

- Rien n’est obligatoire. Sans `#`, une première ligne courte est le titre, et « Ingrédients », « Matériel », « Préparation », « Étapes » ou « Conseils » seuls sur une ligne sont des titres
- Les ingrédients marchent sans tirets si chacun a sa ligne et si la plupart commencent par une quantité
- Les lignes `Nom: valeur` avant le premier titre sont des informations
- `Source:` nomme un fichier, comme la recette photographiée, une adresse ou des mots
- Les listes avant la première étape sont des ingrédients ou du matériel
- Chaque point numéroté est une étape, son nom est en gras au début. Ce qui suit en fait partie, jusqu’au numéro ou titre suivant
- Chaque étape montre les ingrédients qu’il lui faut. Ils doivent s’y appeler comme dans la liste
- `!@{ID}` montre une image, une vidéo, un enregistrement ou un fichier de la galerie. Pas d’images d’internet
- Les durées comme « 25 minutes » ont un [minuteur](help:timers)

## Des ingrédients comme choses

Si un ingrédient existe comme chose, il est associé tout seul : le toucher l’ouvre. Pour les autres, il y a « Créer comme choses » dans les détails, sous « Mentionné dans le texte ». À la main, c’est comme dans tout texte, avec [@](help:mentions).

Il n’y a pas de listes à cocher. Si tu changes les portions, à toi de convertir les quantités.
