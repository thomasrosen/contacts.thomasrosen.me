---
about: Dans quels espaces se trouve une saisie : le carré à côté d’elle, la mettre dans un autre espace ou l’en retirer, où vont les nouveautés.
words: espace, espaces, carré, signe, couleur, plusieurs espaces, partager, retirer, ajouter, saisie, deux fois
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-graph, ai
---
# Saisies dans les espaces

Ce que sont les [espaces](help:areas) et qui peut y faire quoi est expliqué là. Ici, il s’agit d’une seule saisie.

À côté de chaque saisie et à côté du nom se trouve un petit carré de la couleur de son espace. Avec plusieurs espaces, plusieurs carrés se superposent. Un appui dessus ouvre le choix : cocher un espace y met aussi la saisie, le décocher l’en retire. Le carré à côté du nom vaut pour tout ce qui est saisi à ce sujet.

- Une saisie reste toujours dans un espace. Pour la retirer partout, supprime-la.
- Qui voit plusieurs espaces d’une saisie la voit une fois, et une modification vaut dans tous. Qui n’en voit qu’un ne la modifie que là. Les autres la voient alors deux fois.
- Un seul numéro de téléphone dans un espace où le nom ne figure pas y montre la personne sans nom.
- Qui n’est que dans un espace ne voit pas de carrés.
- Plusieurs à la fois : sélectionne des personnes (appui long, Commande et clic, ou trace un rectangle à la souris dans le graphe, l’arbre généalogique et l’organigramme, sur la carte avec Maj). Leur menu propose « Ajouter à un espace » avec tous les espaces et « Nouvel espace ».

Une IA demande avec `get_areas_of` où se trouve quelque chose et le change avec `add_to_area` et `take_out_of_area` : sans `field` pour tout ce qui est saisi à ce sujet, avec `field` pour une saisie.

## Où vont les nouveautés

Ce qui est saisi sur une personne déjà présente dans des espaces que tu modifies va dans tous ces espaces. Une nouvelle relation va dans les espaces des deux côtés. Tout le reste va dans l’espace choisi sous « Les nouveautés vont dans » : sans choix, dans le Carnet d’adresses si tu y modifies, sinon dans le tien. Qui ne fait que lire saisit donc dans son propre espace.
