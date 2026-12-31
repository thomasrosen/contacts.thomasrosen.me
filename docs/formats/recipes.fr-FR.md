---
about: Comment un document devient une recette ou un mode d’emploi, et comment l’écrire pour cela.
words: recette, recettes vides, manque, mode d’emploi, cuisiner, cuire, ingrédients, matériel, étapes, portions, préparation, construire, réparer, photographié
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Recettes et modes d’emploi

Une recette est un document comme un autre, avec une catégorie pour cela, d’habitude « Recipe » ou « Instructions ». Seule la catégorie décide. Lesquelles le font, leur « Type de catégorie » le dit sous Réglages > [Catégories](help:labels). Les tiennes, comme « Pâtisserie », le peuvent aussi.

À quoi ressemble une recette, comment on s’y déplace et comment on y cherche : voir [Regarder les recettes](help:recipe-view).

On écrit librement, sans modèle. Le plus beau résultat vient ainsi :

```
!@{ID}

# Soupe de potiron

Pour les soirs froids, de Mira.

Portions: 4
Durée: 1 heure 10 minutes

## Ingrédients

- 800 g de @{ID|potiron}
- 2 oignons

## Préparation

### Revenir

Fais revenir les oignons 5 minutes.

!@{ID|Voilà à quoi ils doivent ressembler}

### Cuire

Ajoute le potiron, laisse cuire 25 minutes.

| Casserole | Durée |
| --- | --- |
| Autocuiseur | 8 minutes |

## Conseils

Réchauffée, elle est encore meilleure.

Source: @{ID}
```

- `#` est le titre, `##` un chapitre, `###` une étape. L’app numérote les étapes elle-même
- L’image au-dessus du titre ou juste en dessous est la couverture. Le texte sous le titre est la description, elle est sur la couverture et sur la vignette
- Les lignes `Nom: valeur` avant le premier chapitre sont des informations. La durée et les portions sont sur la couverture
- Les ingrédients sont une liste avec la quantité devant. Un `###` parmi eux, comme « Pour la pâte », est un groupe et pas une étape
- Tout ce qui suit un `###` en fait partie, aussi listes, tableaux et images
- `!@{ID}` montre une image, une vidéo, un enregistrement ou un fichier de la galerie. Pas d’images d’internet
- Chaque étape montre les ingrédients qu’il lui faut. Ils doivent s’y appeler comme dans la liste
- Les durées comme « 25 minutes » ont un [minuteur](help:timers), aussi dans les tableaux
- `Source:` nomme un fichier, comme la recette photographiée, une adresse ou des mots

Rien n’est obligatoire. Les listes numérotées sont aussi des étapes (`1. **Revenir:** …`), sans `#` une première ligne courte est le titre, et « Ingrédients » ou « Préparation » seuls sur une ligne sont des titres.

## Des ingrédients comme choses

Si un ingrédient existe comme chose, il est associé tout seul : le toucher l’ouvre. Pour les autres, il y a « Créer comme choses » dans les détails, sous « Mentionné dans le texte ». À la main, c’est comme dans tout texte, avec [@](help:mentions).

Il n’y a pas de listes à cocher. Si tu changes les portions, à toi de convertir les quantités.
