---
about: Ce qu’est un lieu, comment ils naissent des adresses, leurs catégories, leur emplacement et ce que montre la carte.
words: carte, lieu, adresse, emplacement, rue, ville, code postal, région, département, pays, catégorie, sightseeing, rayon, position, coordonnées, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: types, life-story, labels, tidy-up, map-sheets, map-move
---
# Lieux et carte

Un lieu est une maison, une rue, un code postal, une ville, une région ou un pays. Ou un point avec un nom à soi, comme un belvédère. Le café qui s’y trouve est une organisation avec cette adresse.

## À partir des adresses

Chaque partie d’une adresse est un lieu. « Hauptstraße 5a, 50667 Köln, Allemagne » se trouve dans :

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Allemagne

La page d’un lieu montre où il se trouve, ce qu’il contient et tous ceux qui y sont ou y étaient. Un lieu existe tant qu’une adresse s’y trouve. On ne l’ajoute ni ne le supprime.

Changer une adresse ne renomme pas un lieu : l’adresse se trouve alors dans un autre. Majuscules, espaces et « St. » au lieu de « Straße » ne comptent pas, tout le reste si. Quand deux graphies se remarquent, comme « Koeln » et « Köln », les [notifications](help:tidy-up) demandent laquelle garder. Les adresses de l’autre sont réécrites.

## Catégories, emplacement, notes

Chaque lieu peut avoir des [catégories](help:labels), comme « Sightseeing », un emplacement et des notes. Ils restent au lieu, même sans adresse. Les notifications proposent alors de le supprimer.

Une adresse aussi a un emplacement : « Modifier », puis « Ajouter un champ » > « Emplacement ». Avec un numéro, il vaut pour toute la maison.

## Sur la carte

- Les personnes et les lieux sont ronds, les organisations carrées, les photos là où elles ont été prises
- Les lieux et les organisations ont la couleur et le symbole de leur catégorie, ou leur image. Pour un lieu, c’est une photo liée sans personne
- Le nom est à droite, si possible
- Le toucher en fait une grande épingle dont la pointe montre l’endroit exact
- Ce qui se superpose devient un groupe. Le toucher rapproche
- Clic droit ou appui long > « Tout afficher » montre tout dans un rayon, aussi comme filtre
- Dans le champ de recherche, tu choisis quoi voir

Les lieux pâles en tirets sont à peu près là. « Déplacer » fixe l’endroit exact.

## Ajouter des lieux

Un lien partagé de Google Maps ou Plans d’Apple se colle dans tout champ d’adresse. Les listes de Google Maps entrent par l’[import](help:import-export).

Contours et adresses viennent d’OpenStreetMap. Les cartes souvent vues restent sur l’appareil pour les moments sans internet.

## Pour une IA

`get` d’un lieu donne `level` (partie de l’adresse), `liesIn` et `inside`. Les entrées sans `id` ne sont pas encore enregistrées : `create_place` avec `level` et `address` les crée. Les catégories vont dans `labels`, l’emplacement d’une adresse dans `geo` du champ.
