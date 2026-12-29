---
about: How a document becomes a recipe or instructions, and how to write it for that.
words: recipe, recipes empty, missing, instructions, cooking, baking, ingredients, materials, steps, servings, method, build, repair, photographed
tools: add_file, change_media, write_text, replace_text, link_text
see: timers, markdown, mentions, labels
---
# Recipes and Instructions

A recipe is a document like any other, with a label for it, usually “Recipe” or “Instructions”. Only the label decides. Which labels do that is set by their “Type of Label” in Settings > [Labels](help:labels). Your own, such as “Baking”, can do it too. Above the text you switch between the view as a recipe and the Markdown you write in.

All recipes are in the view “Recipes”, which you choose in the navigation at the top. Above the list you sort them by the alphabet, by the date they were added, or by relevance: first what you opened and changed most often. Each one says who made it (“Created By” in the details) and when it was added. A PDF with such a label is there too. Instructions are under “Files”.

You can write freely, there is no template. Written like this, everything is recognised:

```
# Pumpkin Soup

Servings: 4
Duration: 1 hour 10 minutes

From Mira, for cold evenings.

!@{ID}

## Ingredients

- 800 g @{ID|pumpkin}
- 2 onions

## Method

1. **Fry:** Sweat the onions for 5 minutes.

   !@{ID|This is how they should look}
2. **Cook:** Add the pumpkin, simmer for 25 minutes.

Source: @{ID}
```

- None of it is required. Without a `#`, a short first line is the title, and “Ingredients”, “Materials”, “Method”, “Steps” or “Tips” alone in a line are headings
- Ingredients also work without dashes if each has its own line and most begin with an amount
- Lines `Name: value` before the first heading are details
- `Source:` names a file such as the photographed recipe, an address or words
- Lists before the first step are ingredients or materials
- Every numbered item is a step, its name stands in bold at the start. Everything below belongs to it, up to the next number or heading
- Every step shows which ingredients it needs. For that, they have to be called the same there as in the list
- `!@{ID}` shows a picture, video, recording or file from the gallery. Pictures from the internet don’t work
- Times such as “25 minutes” have a [timer](help:timers)

## Ingredients as Things

If an ingredient exists as a thing, it is linked by itself: a tap opens it, with its picture and everything you know about it. For all others there is the button “Create as Things” in the details, under “Mentioned in the Text”. By hand it works as in any text, with [@](help:mentions).

There are no checklists to tick off. If you change the number of servings, you have to convert the amounts yourself.
