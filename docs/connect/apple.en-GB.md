---
about: Which AI reads facts, and when that is Apple’s own model on the Mac.
words: Apple Intelligence, Mac, AI, English, language, local, offline, cloud, privacy, model, desktop app, playground
see: search, facts, servers
---
# Apple Intelligence on the Mac

Some Macs already have an AI model by Apple. The desktop app lets it read simple facts in English, for example “Lea is allergic to nuts”. It costs nothing, works without the internet, and what it reads doesn’t leave the Mac. It gets German, long sentences and searches wrong too often, so it is only given those.

## Which one reads what

For every fact, the app takes the first model that fits:

1. Apple’s model on the Mac, if the sentence is in English and only says what somebody likes, can’t have, wants, can do or has
2. the model for facts on this device, if you loaded it
3. an AI in the cloud, if none is loaded on the device

If one has no answer, it is the next one’s turn. With the model for facts loaded, no fact goes to the cloud. Searches are always read by the cloud.

## What it needs

- a Mac with macOS 27 that supports Apple Intelligence
- Apple Intelligence turned on, in System Settings
- the desktop app

There is nothing to set up or confirm in the app. The row “Apple” in the overview of the AI shows whether the model is ready.

## Other devices

If another device is signed in to this Mac, for example an iPhone in the same network, it asks the Mac too. How to sign in is explained under [servers](help:servers).

## What it can’t do

- transcribe recordings, there is a [model of its own](help:servers) for that
- describe pictures
- translate searches
- answer several questions at once, it reads one after the other

When the AI in the cloud reads a sentence, it leaves the device.
