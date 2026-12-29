---
about: How a text becomes a recipe or instructions, and how to write it for that.
words: recipe, instructions, cooking, baking, ingredients, materials, steps, servings, method, build, repair, photographed
tools: add_file, change_media, write_text, replace_text
see: timers, markdown, mentions
---
# Recipes and Instructions

A text becomes a recipe or instructions when it says so at the top. When you read it, ingredients, steps and pictures are neatly arranged. “Edit” shows the text. In the details you can switch it under “Type”.

```
---
Type: Recipe
Servings: 4
Duration: 1 hour 10 minutes
Source: @{ID}
---
# Pumpkin Soup

From Mira, for cold evenings.

!@{ID}

## Ingredients

- 800 g pumpkin
- 2 onions

## Method

1. **Fry:** Sweat the onions for 5 minutes.

   !@{ID|This is how they should look}
2. **Cook:** Add the pumpkin, simmer for 25 minutes.
```

- `Type` is `Recipe` or `Instructions`, any other line `Name: value` is shown as a detail at the top
- `Source` names a file such as the photographed recipe, an address or words
- Lists before the first step are ingredients or materials
- Every numbered item is a step, its name stands in bold at the start
- `!@{ID}` shows a picture, video, recording or file from the gallery. The first picture before the ingredients stands big at the top. Pictures from the internet don’t work
- Times such as “25 minutes” start a [timer](help:timers)

There are no checklists to tick off. If you change the number of servings, you have to convert the amounts yourself.
