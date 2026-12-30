---
about: Dans quels espaces se trouve une saisie : le carré à côté d’elle, la mettre dans un autre espace ou l’en retirer, où vont les nouveautés.
words: espace, espaces, carré, signe, couleur, plusieurs espaces, partager, retirer, ajouter, saisie, deux fois, les nouveautés vont dans, événement, lieu, fait, relation, catégorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Saisies dans les espaces

Ce que sont les [espaces](help:areas) et qui peut y faire quoi est expliqué là. Ici, il s’agit d’une seule saisie.

À côté de chaque saisie et du nom se trouve un petit carré de la couleur de son espace. Avec plusieurs espaces, plusieurs carrés se superposent. Un appui dessus ouvre le choix : cocher un espace y met aussi la saisie, le décocher l’en retire. Le carré à côté du nom vaut pour tout ce qui est saisi à ce sujet. Il se trouve aussi sur les événements, les lieux, les faits, les relations et les catégories. Dans le choix, un symbole montre ce que tu peux faire dans l’espace : lire, modifier ou modérer. Là où tu ne fais que lire, il est gris.

- Une saisie reste toujours dans un espace. Pour la retirer partout, supprime-la.
- Retirer une personne d’un espace supprime ce qui n’est saisi que là.
- Qui voit plusieurs espaces d’une saisie la voit une fois, et une modification vaut dans tous. Qui n’en voit qu’un ne la modifie que là. Les autres la voient alors deux fois.
- Un seul numéro de téléphone dans un espace où le nom ne figure pas y montre la personne sans nom.
- Qui n’est que dans un espace ne voit pas de carrés.
- Plusieurs à la fois : sélectionne des personnes. Leur menu propose « Espaces ». Cocher les y met toutes, décocher les retire. Si seules certaines y sont, « Retirer » vaut pour elles. Comment le faire à la souris : [Espaces dans le graphe](help:area-graph). Ce que deviennent les relations : [Relations dans les espaces](help:area-links).

Une IA demande avec `get_areas_of` où se trouve quelque chose et le change avec `add_to_area` et `take_out_of_area` : sans `field` pour tout ce qui est saisi à ce sujet, avec `field` pour une saisie.

## Où vont les nouveautés

Ce qui est saisi sur une personne déjà présente dans des espaces que tu modifies va dans tous ces espaces. Une nouvelle relation va dans les espaces des deux côtés, et qui est créé avec elle va dans ceux de l’autre côté. Ce que tu crées depuis une page, par exemple un événement chez une personne ou quelqu’un sur une photo, va dans ses espaces. Tout le reste va dans les espaces cochés sous « Les nouveautés vont dans », un ou plusieurs. C’est dans le menu « Ajouter » et sous Réglages > Espaces. Sans choix, c’est le Carnet d’adresses si tu y modifies, sinon ton propre espace. Qui ne fait que lire saisit donc dans son propre espace.

Tant que rien n’est saisi sur une nouveauté, son carré montre où iront les premières saisies. Cela peut encore y être changé.
