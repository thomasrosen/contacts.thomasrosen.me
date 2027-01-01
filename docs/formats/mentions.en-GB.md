---
about: Linking people and anything else in texts, with @{ID} and @{ID|words}.
words: mention, @, link, ID, name, reference, brackets, minutes, mentioned in the text, automatic
tools: get_mentions, find_mentions, link_text, search
see: markdown, facts, notes
---
# Mentions

In texts, notes and facts you can link any person, organisation, place, event, thing and file. While writing, “@” opens the choice. The chain symbol links words that are selected.

## How it stands in the text

- `@{k7Rm2xP}` shows the name as it is now
- `@{k7Rm2xP|her brother}` shows your own words “her brother”
- `@{k7Rm2xP,m4Tq9wZ|her parents}` are words that mean several
- `!@{k7Rm2xP}` at the start of a line shows a file right there, a picture for example in full

## What the app finds by itself

It recognises people, organisations, places, events, things, other files, phone numbers, email addresses, dates and times.

- **Sure** are whole names. A first name alone is mostly just a suggestion to confirm
- **Texts and minutes:** “Link All Sure Ones” under “Mentioned in the Text” sets the links. The wording stays
- **New transcripts** and texts from a connected AI are linked right away
- **[Recipes](help:recipes)** are linked by themselves when you read them
- **Photos, videos and PDFs:** the text read in them is linked when you look at it, the file stays as it is

## Good to know

- The ID is at the very bottom of each page with a button to copy it
- `|`, `}`, `,` and `\` get a `\` before them if they belong to the words or the ID
- Before the words there is a small picture of the person or organisation, for a place its round symbol. A thing has none
- Places that only stand in addresses stand in the text like this: `@{adr:locality\|DE\|Köln}`
- If the file is opened elsewhere, the signs stay there and still count afterwards

If somebody is renamed, the name changes everywhere there is `@{ID}`. Your own words stay.

Each page says in which texts somebody or something is mentioned, files too.
