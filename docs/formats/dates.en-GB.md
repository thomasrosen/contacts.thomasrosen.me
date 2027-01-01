---
about: Dates with missing parts and with “≈”, and how they are stored.
words: date, approximate, about, circa, estimated, year, month, period, from, to, ISO 8601, unknown
tools: add_fields, change_field, connect, create_event
see: people, connections, events
---
# Approximate Dates

Day, month and year are separate fields. What you don’t know stays empty. Never make anything up: just the year is better than a wrong 1 January.

Tap the day or the calendar symbol to open a calendar below it. Tap the month in it to go to the years. Tap the day again to type it. Once the date is complete, the day of the week is above the day.

## With “≈”

If a date is only roughly known, “≈” next to it says how far off the real one is at most: earlier (−), later (+) or both, in days, weeks, months or years.

So “over some time before today” is to = this year with ≈ −.

## How it is stored

| Stored | Meaning |
| --- | --- |
| `2023` | in 2023 |
| `2023-10` | in October 2023 |
| `2023-10-04` | on 4 October 2023 |
| `--10-04` | every year on 4 October, year unknown |
| `2023-10-04T21:00` | with a time, only for events and when tasks are due |

For “≈”: `+2` up to 2 years later, `-5` up to 5 years earlier, `+2/-5` both. Months with `m` (`+3m`), days with `d`, hours with `h`.

## From and to

From and to need a year. A detail without an end is still true. Times are always those of the place.
