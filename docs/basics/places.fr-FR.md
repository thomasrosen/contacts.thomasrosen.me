---
about: Ce qu’est un lieu, comment ils naissent des adresses, leurs catégories et leur emplacement.
words: carte, lieu, adresse, emplacement, rue, ville, code postal, région, département, pays, catégorie, sightseeing, rayon, position, coordonnées, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: map, types, life-story, labels, tidy-up
---
# Lieux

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

## Ouvrir dans d’autres cartes

Sur chaque adresse, aussi des personnes et événements, et chaque lieu : un clic droit ou un appui long ouvre Google Maps, Plans d’Apple ou OpenStreetMap.

## Ajouter des lieux

Un lien partagé de Google Maps ou Plans d’Apple se colle dans tout champ d’adresse. Les listes de Google Maps entrent par l’[import](help:import-export).

Contours et adresses viennent d’OpenStreetMap. Les cartes souvent vues restent sur l’appareil pour les moments sans internet.

## Pour une IA

`get` d’un lieu donne `level` (partie de l’adresse), `liesIn` et `inside`. Les entrées sans `id` ne sont pas encore enregistrées : `create_place` avec `level` et `address` les crée. Les catégories vont dans `labels`, l’emplacement d’une adresse dans `geo` du champ.
