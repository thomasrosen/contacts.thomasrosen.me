---
about: Connecting Claude and others over MCP, and what they may and may not do.
words: AI, MCP, Claude, ChatGPT, connector, API, key, permissions, privacy, protocol, assistant
tools: overview, get_help, batch
see: sources, transcripts
---
# Connecting an AI

Claude and other programs that understand MCP can look things up in the address book and add to it. Settings > “Connect to AI” creates a key and shows where it goes.

## What it can do

Almost everything that can be done by hand in the app: search, add and change people, connections, events, tasks, places and facts, add files of up to 5 MB, write transcripts and notes, give sources, merge duplicates. Up to 10 steps at once.

It can look up how something works in this help.

## What it can’t do

- see or change who has access
- restore backups
- change settings of the device
- recognise faces or voices
- add files over 5 MB
- see what a view looks like right now

## Permissions

Every key has its own permissions per kind of data: read, write, delete. On top of that it sees and may do only what its person may in their [areas](help:areas). A new one may not delete. It is valid for a quarter of a year at most and can be turned off at any time. What it changes is listed under the person it acts for.

Deleting, replacing and new [labels](help:labels) only work in two steps: first the server says what would happen, then it has to be confirmed. This only works one at a time, never for several at once.

## How it should work

1. First store what it was given: the conversation as a protocol, the file itself
2. Look up who is there already
3. Enter things, every detail with its [source](help:sources)
4. End rather than delete, ask rather than guess

What the AI reads goes to its provider.
