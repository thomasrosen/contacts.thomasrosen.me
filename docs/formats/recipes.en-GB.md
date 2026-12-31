---
about: How a document becomes a recipe or instructions, and how to write it for that.
words: recipe, recipes empty, missing, instructions, cooking, baking, ingredients, materials, steps, servings, method, build, repair, photographed
tools: add_file, change_media, write_text, replace_text, link_text
see: recipe-view, timers, markdown, mentions, labels
---
# Recipes and Instructions

A recipe is a document like any other, with a label for it, usually “Recipe” or “Instructions”. Only the label decides. Which labels do that is set by their “Type of Label” in Settings > [Labels](help:labels). Your own, such as “Baking”, can do it too.

What a recipe looks like, how you move through it and how you search in it stands in [Viewing Recipes](help:recipe-view).

You can write freely, there is no template. It looks best like this:

```
!@{ID}

# Pumpkin Soup

For cold evenings, from Mira.

Servings: 4
Duration: 1 hour 10 minutes

## Ingredients

- 800 g @{ID|pumpkin}
- 2 onions

## Method

### Fry

Sweat the onions for 5 minutes.

!@{ID|This is how they should look}

### Cook

Add the pumpkin, simmer for 25 minutes.

| Pot | Time |
| --- | --- |
| Pressure cooker | 8 minutes |

## Tips

Tastes even better warmed up.

Source: @{ID}
```

- `#` is the title, `##` a chapter, `###` a step. The app counts the steps itself, through several chapters too, so the number doesn’t belong in the heading
- The picture above or directly below the title is the cover. The text below the title is the description, it stands on the cover and on the tile
- Lines `Name: value` before the first chapter are details. Duration and servings stand on the cover
- Ingredients are a list with the amount in front. A `###` among them such as “For the dough” is a group, not a step
- Everything below a `###` belongs to the step: text, lists, tables, pictures
- `!@{ID}` shows a picture, video, recording or file from the gallery. Pictures from the internet don’t work
- Every step shows which ingredients it needs. For that, they have to be called the same there as in the list
- Times such as “25 minutes” have a [timer](help:timers), in tables too
- `Source:` names a file such as the photographed recipe, an address or words

None of it is required. Numbered lists are steps too (`1. **Fry:** …`), without a `#` a short first line is the title, and “Ingredients” or “Method” alone in a line are headings.

## Ingredients as Things

If an ingredient exists as a thing, it is linked by itself: a tap opens it, with its picture and everything you know about it. For all others there is the button “Create as Things” in the details, under “Mentioned in the Text”. By hand it works as in any text, with [@](help:mentions).

There are no checklists to tick off. If you change the number of servings, you have to convert the amounts yourself.
