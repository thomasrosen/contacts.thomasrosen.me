---
about: What a place is, how addresses become places, labels and location of places and what the map shows.
words: map, place, address, location, street, town, city, postcode, state, country, label, sightseeing, radius, position, coordinates, Google Maps, OpenStreetMap
tools: create_place, change_place, merge_places, get, add_fields, change_field
see: types, life-story, labels, tidy-up, map-sheets, map-move
---
# Places and Map

A place is a house, a street, a postcode, a town, a state or a country. Or a point with its own name, like a viewpoint. The café there is an organisation with that address.

## From addresses

Every part of an address is a place of its own. “Hauptstraße 5a, 50667 Köln, Germany” lies in:

- Hauptstraße 5a
- Hauptstraße
- 50667 Köln
- Köln
- Germany

The page of a place shows what it lies in, what lies inside and everyone who is or was there. A place is there as long as an address lies in it. You neither add nor delete it.

Changing an address doesn’t rename a place: the address then lies in another one. Upper and lower case, spaces and “St.” instead of “Street” make no difference, everything else does. When two spellings stand out, such as “Koeln” and “Köln”, the [notifications](help:tidy-up) ask which one stays. The addresses of the other are then rewritten.

## Labels, location, notes

Every place can have [labels](help:labels), such as “Sightseeing”, plus a location and notes. They stay with the place, even when no address lies in it any more. The notifications then offer to delete it.

Every address has a location too: “Edit”, then “Add Field” > “Location” on the address. For an address with a house number it holds for everyone in that house.

## On the map

- People and places are round, organisations square, photos lie where they were taken
- Places and organisations have the colour and symbol of their label, or their picture. For places: a linked photo without people
- The name is to the right if there is room
- A tap makes it a large pin whose tip shows the exact spot
- What overlaps becomes a group. A tap moves closer
- Right-click or long-press > “Show All” shows everything within a radius, also as a filter
- Choose what to see in the search field

Pale, dashed places are only roughly there. “Move” sets the exact spot.

## Adding places

A shared link from Google Maps or Apple Maps can be pasted into any address field. Lists saved in Google Maps come in through the [import](help:import-export).

Outlines and addresses come from OpenStreetMap. Maps you look at often stay on the device for when there is no internet.

## For an AI

`get` of a place gives `level` (which part of the address), `liesIn` and `inside`. Entries without an `id` aren’t stored yet: `create_place` with `level` and `address` adds them, for a label for example. Labels go in as `labels`, a location of an address as `geo` of the field.
