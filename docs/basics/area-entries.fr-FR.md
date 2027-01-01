---
about: Dans quels espaces se trouve une saisie : le carré à côté d’elle, la mettre dans un autre espace ou l’en retirer, où vont les nouveautés.
words: espace, espaces, carré, signe, couleur, plusieurs espaces, partager, retirer, ajouter, saisie, deux fois, les nouveautés vont dans, événement, lieu, fait, relation, catégorie
tools: get_areas_of, add_to_area, take_out_of_area
see: areas, area-files, area-graph, area-links, ai
---
# Saisies dans les espaces

Tout se trouve dans des [espaces](help:areas). Ici, il s’agit d’une saisie.

À côté de chaque saisie et du nom se trouve un petit carré de la couleur de son espace. Avec plusieurs espaces, ils se superposent. Un appui dessus ouvre le choix : cocher un espace y met aussi la saisie, le décocher l’en retire. Le carré à côté du nom vaut pour tout ce qui est saisi à ce sujet. Événements, lieux, faits, relations et catégories en ont un aussi. Dans les listes, il informe seulement. Un symbole y dit ce que tu peux faire dans l’espace : lire (gris), modifier ou modérer.

- Une saisie est toujours dans au moins un espace. Pour la déplacer, coche d’abord le nouveau, puis décoche l’ancien. Seule la suppression l’efface.
- Ce qui n’est saisi que dans l’espace d’où tu retires une personne y reste. Un tiret remplace alors la coche.
- Qui voit plusieurs espaces d’une saisie la voit une fois, et une modification vaut dans tous. Qui n’en voit qu’un ne la modifie que là. Les autres la voient alors deux fois.
- Un numéro de téléphone seul dans un espace y montre la personne sans nom.
- Qui n’est que dans un espace ne voit pas de carrés.
- Plusieurs à la fois : sélectionne des personnes et ouvre « Espaces » dans le menu. Coche : toutes y sont, tiret : certaines ou une partie seulement. Un clic les y met ou les retire toutes.
- Un clic vaut après une seconde ou à la fermeture du menu. D’ici là, un autre clic l’annule.
- Un espace où tu ne vois rien n’est pas dans la liste, sauf si tu en fais partie.

Une IA demande avec `get_areas_of` où se trouve quelque chose et le change avec `add_to_area` et `take_out_of_area` : sans `field` pour tout ce qui est saisi à ce sujet, avec `field` pour une saisie.

## Où vont les nouveautés

Ce qui est saisi sur une personne déjà présente dans des espaces que tu modifies va dans tous ces espaces. Une nouvelle relation va dans les espaces des deux côtés, et qui est créé avec elle va dans ceux de l’autre côté. Ce que tu crées depuis une page, par exemple un événement chez une personne, va dans ses espaces. Tout le reste va dans les espaces cochés sous « Les nouveautés vont dans », un ou plusieurs. C’est dans le menu « Ajouter » et sous Réglages > Espaces. Sans choix : le Carnet d’adresses si tu y modifies, sinon ton propre espace.

Tant que rien n’est saisi sur une nouveauté, son carré montre où iront les premières saisies et permet de le changer.
